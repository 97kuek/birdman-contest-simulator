import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import * as THREE from 'three';
import { unloadedGeometry } from './aircraft/tyre.js';
import { wingContactTree } from '../domain/wing-contact.js';
import { CG_HEIGHT, hull2D } from '../domain/flight.js';

export function modelHull(model) {
  // Compose only aircraft-local transforms so a previous landing pose cannot
  // change hull vertices through floating point cancellation in world space.
  const hinge = model.getObjectByName('rudder-hinge');
  const elevatorHinge = model.getObjectByName('elevator-hinge');
  const point = new THREE.Vector3(),
    points = [],
    fixed = [], disk = [],
    fin = [],
    elevator = [];
  const left = [], right = [], referenceWing = [], bodyPlanar = [];
  let flaperons = false;
  // The Ren fairing and canopy share elliptical frames at fixed Z.
  // Join exported shell seams at millimetre precision before taking radii.
  const frames = new Map();
  const stations = model.userData.waterStations;
  function includeFrame({ x, y, z }) {
    const aft = Math.round(1000 * z) / 1000;
    let frame = frames.get(aft);
    if (!frame) {
      frame = { aft, width: 0, low: Infinity, high: -Infinity };
      frames.set(aft, frame);
    }
    frame.width = Math.max(frame.width, Math.abs(x));
    frame.low = Math.min(frame.low, y - CG_HEIGHT);
    frame.high = Math.max(frame.high, y - CG_HEIGHT);
  }
  function collect(part, transform, vertices = fixed) {
    if (part.name === 'pilot' || part.userData.excludeFromHull) return;
    if (part.name === 'propeller-swept-disk') vertices = disk;
    if (part.isMesh) {
      const attr = unloadedGeometry(part).attributes.position;
      const shell = part.name === 'foam-fairing' || part.name === 'windshield';
      for (let i = 0; i < attr.count; i++) {
        point.fromBufferAttribute(attr, i).applyMatrix4(transform);
        if (shell && !stations) includeFrame(point);
        const side = part.userData.wingSide;
        if (side) {
          const [bend, twist, foldUp, foldDown, flapSin, flapCos] = part.geometry.morphAttributes.position;
          const vertex = [point.z, point.y - CG_HEIGHT, point.x, bend.getY(i),
            twist.getZ(i), twist.getY(i), foldUp.getX(i) * transform.elements[0], foldUp.getY(i), foldDown.getX(i) * transform.elements[0], foldDown.getY(i)];
          if (flapSin && flapCos) {
            flaperons = true;
            const dy = flapSin.getY(i), dz = flapSin.getZ(i);
            const cy = flapCos.getY(i), cz = flapCos.getZ(i);
            if (dy || dz || cy || cz) vertex.push(dy, dz, cy, cz);
          }
          (side < 0 ? left : right).push(vertex);
          point.y += part.userData.referenceTip * bend.getY(i);
          referenceWing.push(point.clone());
        } else {
          vertices.push(point.clone());
          bodyPlanar.push([point.z, point.y - CG_HEIGHT]);
        }
        points.push([point.z, point.y - CG_HEIGHT]);
      }
    }
    for (const child of part.children) {
      if (child.matrixAutoUpdate) child.updateMatrix();
      // The circular tyre envelope must not depend on the spoke phase.
      const moving = child === hinge || child === elevatorHinge || child.name === 'landing-wheel';
      const local = moving ? new THREE.Matrix4().makeTranslation(child.position) : child.matrix;
      const group = child === hinge ? fin : child === elevatorHinge ? elevator : vertices;
      collect(child, new THREE.Matrix4().multiplyMatrices(transform, local), group);
    }
  }
  collect(model, new THREE.Matrix4());
  const hull = hull2D(points);
  function corners(points) {
    const shell = new ConvexHull().setFromPoints(points);
    const vertices = new Set();
    for (const { edge } of shell.faces) {
      vertices.add(edge.head().point);
      vertices.add(edge.next.head().point);
      vertices.add(edge.prev.head().point);
    }
    return [...vertices].map(p => [p.z, p.y - CG_HEIGHT, p.x]);
  }
  hull.fixed = corners(fixed.concat(disk, referenceWing));
  hull.bodyFixed = corners(fixed.concat(disk));
  hull.bodyPlanar = hull2D(bodyPlanar);
  if (left.length && right.length) {
    // Shore crossing tracks the leading edge at the outermost rib.
    const tip = points => points.reduce((a, b) =>
      Math.abs(b[2]) > Math.abs(a[2]) || (b[2] === a[2] && b[0] < a[0]) ? b : a);
    hull.wingTips = { left: tip(left), right: tip(right) };
    hull.wings = { left: wingContactTree(left, flaperons), right: wingContactTree(right, flaperons) };
    if (flaperons) hull.wings.flaperons = true;
  }
  hull.fin = corners(fin);
  hull.hingeZ = hinge.position.z;
  hull.spatial = [...hull.fixed, ...hull.fin];
  if (elevatorHinge) {
    hull.elevator = corners(elevator);
    hull.elevatorHingeZ = elevatorHinge.position.z;
    hull.elevatorHingeUp = elevatorHinge.position.y - CG_HEIGHT;
    hull.spatial.push(...hull.elevator);
  }
  hull.bodySpatial = hull.bodyFixed.concat(hull.fin, hull.elevator ?? []);
  // The swept disk remains conservative for rigid obstacles. On water the
  // blade phase determines first impact, so keep a disk-free body alongside it.
  const rotor = model.getObjectByName('propeller');
  if (rotor && disk.length) {
    const bodyFixed = corners(fixed);
    const bodySpatial = bodyFixed.concat(hull.fin, hull.elevator ?? []);
    const vertices = [];
    for (const blade of rotor.children) {
      const attr = blade.geometry.attributes.position;
      for (let i = 0; i < attr.count; i++) vertices.push(point.fromBufferAttribute(attr, i).applyMatrix4(blade.matrix).clone());
    }
    const blades = corners(vertices).map(([z, y, x]) => [z, y + CG_HEIGHT, x]);
    const radius = Math.max(...blades.map(([z,y,x]) => Math.hypot(y,x)));
    const thickness = Math.max(...blades.map(([z]) => Math.abs(z)));
    const bodyPlanar = hull2D(bodySpatial.slice());
    const { fin, elevator, hingeZ, elevatorHingeZ, elevatorHingeUp, wings } = hull;
    const fairing = stations ? stations.map(({ aft, width, low, high }) => ({
      aft, width, up: (high + low) / 2 - CG_HEIGHT, radius: (high - low) / 2,
    })) : [...frames.values()].sort((a, b) => a.aft - b.aft)
      .map(({ aft, width, low, high }) => ({ aft, width, up: (high + low) / 2, radius: (high - low) / 2 }));
    hull.water = { fairing, fin, elevator, hingeZ, elevatorHingeZ, elevatorHingeUp, wings,
      bodyFixed, bodySpatial, bodyPlanar, planar: bodyPlanar, spatial: bodySpatial, fixed: bodyFixed,
      rotor: { blades, radius, thickness, up: rotor.position.y - CG_HEIGHT, aft: rotor.position.z } };
  }
  return hull;
}
