import * as THREE from 'three';
import { attitude } from '../domain/body-motion.js';
import { CG_HEIGHT } from '../domain/aircraft-dynamics.js';
import { sparAt } from '../domain/ren-wing.js';
import { wingGripSpan } from '../domain/runway-support.js';
import { AIR_DENSITY, flightDensity } from '../domain/atmosphere.js';
import { windAt } from '../domain/weather.js';
import { attachmentWind, freeLine, dragAreaPerMetre, lineLength, lineWindHeight,
  weightPerMetre } from '../domain/recovery-line.js';

// The Blender cord runs along local +Z, exported as glTF +Y. Bend its
// authored cross sections onto the path without stretching their diameter.
function lineMesh(model, parent, scale) {
  const source = model.getObjectByName('WingHandlingLine');
  const rest = source.geometry.getAttribute('position');
  const rows = new Map();
  for (let i = 0; i < rest.count; i++) {
    const y = rest.getY(i);
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y).push(i);
  }
  const bounds = source.geometry.boundingBox;
  const rings = [...rows].sort(([a], [b]) => a - b).map(([y, indices]) => ({
    fraction: (y - bounds.min.y) / (bounds.max.y - bounds.min.y), indices, center: new THREE.Vector3(),
  }));
  const geometry = source.geometry.clone();
  const position = geometry.getAttribute('position').setUsage(THREE.DynamicDrawUsage);
  const normal = geometry.getAttribute('normal').setUsage(THREE.DynamicDrawUsage);
  const restNormal = source.geometry.getAttribute('normal');
  const mesh = new THREE.Mesh(geometry, source.material);
  mesh.name = '翼の保持索';
  mesh.castShadow = true;
  parent.add(mesh);

  const tangent = new THREE.Vector3(), across = new THREE.Vector3(), radial = new THREE.Vector3();
  const direction = new THREE.Vector3(), previous = new THREE.Vector3(), turn = new THREE.Quaternion();
  const radius = Math.hypot(Math.max(-bounds.min.x, bounds.max.x), Math.max(-bounds.min.z, bounds.max.z));
  function deform(at) {
    geometry.boundingBox.makeEmpty();
    for (const ring of rings) {
      at(ring.fraction, ring.center);
      geometry.boundingBox.expandByPoint(ring.center);
    }
    geometry.boundingBox.expandByScalar(radius / scale);
    geometry.boundingBox.getBoundingSphere(geometry.boundingSphere);
    for (const [i, ring] of rings.entries()) {
      const before = rings[Math.max(0, i - 1)], after = rings[Math.min(i + 1, rings.length - 1)];
      tangent.subVectors(after.center, before.center).normalize();
      // Transport the cross section through the turn at the hands without
      // flipping the tracer when the rope happens to point straight aft.
      if (i === 0) {
        across.set(1, 0, 0);
        if (Math.abs(tangent.x) > .9) across.set(0, 0, 1);
        across.addScaledVector(tangent, -tangent.dot(across)).normalize();
      } else across.applyQuaternion(turn.setFromUnitVectors(previous, tangent));
      previous.copy(tangent);
      radial.crossVectors(across, tangent);
      for (const j of ring.indices) {
        direction.copy(ring.center).addScaledVector(across, rest.getX(j) / scale)
          .addScaledVector(radial, rest.getZ(j) / scale);
        position.setXYZ(j, direction.x, direction.y, direction.z);
        direction.copy(across).multiplyScalar(restNormal.getX(j)).addScaledVector(tangent, restNormal.getY(j))
          .addScaledVector(radial, restNormal.getZ(j));
        normal.setXYZ(j, direction.x, direction.y, direction.z);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }

  return { mesh, deform, radius };
}

export function holdLine(arm, offset=0) {
  // A stacked grip ahead of the chest leaves room for the face and bent elbows.
  arm.grip.set(offset + arm.sign*.05, 1.09 + arm.sign*.083, -.56);
}

export function createWingHandlingLine(model, member) {
  const { mesh, deform } = lineMesh(model, member.root, member.scale);
  const points = Array.from({ length: 5 }, () => new THREE.Vector3());
  const path = new THREE.CatmullRomCurve3(points);
  const direction = new THREE.Vector3();
  // All guide points are in the runner's frame. After a handoff the wing
  // end folds down beside the upper palm while the other end hangs free.
  function pose(anchor, release, speed) {
    const [tip, slack, upper, lower, tail] = points;
    upper.copy(member.arms[1].end.position);
    lower.copy(member.arms[0].end.position);
    direction.set(upper.x, upper.y - .52, upper.z + .12);
    tip.lerpVectors(anchor, direction, release);
    slack.lerpVectors(tip, upper, .5);
    slack.y -= .045 + .10 * release;
    slack.z += .045 + .10 * release;
    tail.copy(lower);
    tail.y -= .25;
    tail.z += .025 + .045 * Math.min(1, speed / 4);

    deform((t, point) => path.getPoint(t, point));
  }
  return { mesh, pose };
}

// A runway retrieval line stays on the wing. In the runway frame, a
// positive crosswind blows towards -X and a headwind towards +Z.
export function createLandingLine(model, group, side) {
  const { mesh, deform, radius } = lineMesh(model, group, 1);
  mesh.name = (side < 0 ? '左翼' : '右翼') + '・回収索';
  const slide = new THREE.Vector3(), wind = new THREE.Vector3(), free = new THREE.Vector3(), bend = new THREE.Vector3();
  const upper = new THREE.Vector3(), lower = new THREE.Vector3(), chord = new THREE.Vector3();
  const position = { windSurface: 'runway' };

  function pose(anchor, sample, mode, member, runner) {
    const { groundSpeed = 0, track = 0, yawRate = 0, rollRate = 0, pitchRate = 0, verticalSpeed = 0 } = sample;
    const axes = attitude(sample), drift = track - sample.heading;
    const arm = side * wingGripSpan;
    const tip = side < 0 ? sample.wing?.leftTip : sample.wing?.rightTip;
    const rate = side < 0 ? sample.wing?.leftTipRate : sample.wing?.rightTipRate;
    position.right = anchor.x;
    position.forward = -anchor.z;
    position.height = lineWindHeight(anchor.y);
    position.pathLength = sample.pathLength;
    position.gustOffset = sample.gustOffset ?? 0;
    const air = windAt(mode, position, sample.windTime ?? sample.t);
    const density = flightDensity(mode, position.gustOffset, AIR_DENSITY);
    const flow = attachmentWind(axes, air, arm, CG_HEIGHT - sparAt(arm, tip ?? 0), rate ?? 0,
      groundSpeed * Math.cos(drift), groundSpeed * Math.sin(drift), verticalSpeed, rollRate, pitchRate, yawRate);
    const direction = freeLine(flow, density, anchor.y);
    const { sh, ch } = axes;
    wind.set(flow.right * ch + flow.forward * sh, -flow.down, flow.right * sh - flow.forward * ch);
    free.set(direction.right * ch + direction.forward * sh, -direction.down,
      direction.right * sh - direction.forward * ch);

    const gather = member && !runner.target?.direct ? THREE.MathUtils.smoothstep(runner.reach ?? 0, .55, 1) : 0;
    let excess;
    if (gather) {
      member.root.updateMatrix();
      const hand = side > 0 ? 1 : 0;
      upper.copy(member.arms[hand].end.position).applyMatrix4(member.root.matrix);
      lower.copy(member.arms[1 - hand].end.position).applyMatrix4(member.root.matrix);
      const length = chord.subVectors(upper, anchor).length();
      excess = Math.max(0, lineLength - length - upper.distanceTo(lower));
      chord.normalize();
      // Normal drag and weight, projected onto the transverse plane.
      bend.copy(wind).addScaledVector(chord, -wind.dot(chord));
      bend.multiplyScalar(density * dragAreaPerMetre * bend.length());
      bend.y -= weightPerMetre;
      bend.addScaledVector(chord, -bend.dot(chord));
      // Small-sag approximation w L² / (8 T), limited for slack grips.
      const tension = -runner.verticalN / Math.max(.1, Math.abs(chord.y));
      bend.multiplyScalar(length ** 2 / (8 * Math.max(.1, tension))).clampLength(0, .15 * length);
    }
    // Lay excess cord along the surface, without collapsing whole rings.
    const hanging = Math.max(0, anchor.y - radius) / Math.max(1e-8, direction.down);
    slide.set(free.x, 0, free.z);
    if (!slide.lengthSq()) slide.z = 1;
    slide.normalize();
    deform((u, point) => {
      const distance = lineLength * u;
      point.copy(anchor).addScaledVector(free, Math.min(distance, hanging))
        .addScaledVector(slide, Math.max(0, distance - hanging));
      if (gather) {
        if (u <= .5) {
          const t = 2 * u;
          chord.lerpVectors(anchor, upper, t).addScaledVector(bend, 4 * t * (1 - t));
        } else if (u <= .75) chord.lerpVectors(upper, lower, (u - .5) * 4);
        else chord.copy(lower).addScaledVector(free, 4 * (u - .75) * excess);
        point.lerp(chord, gather);
      }
      point.y = Math.max(radius, point.y);
    });
  }
  return { mesh, pose };
}
