import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, Sphere, Vector3 } from 'three';
import { RAD_PER_RPM } from '../../domain/units.js';

// Group the actual Blender sections by signed radius. Keep their axial
// thickness: viewed from an angle the near and far edges no longer coincide.
function sections(blade) {
  const rows = new Map(), p = blade.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y).push([p.getX(i), p.getZ(i)]);
  }
  return [...rows].sort(([a], [b]) => Math.abs(a) - Math.abs(b));
}

// The overlap of a blade's angular width and a centred box shutter is a
// trapezoid. Subdivide the plateau so that long exposures follow an arc.
const plateauSegments = 6;
const columns = plateauSegments + 3;
const minSweep = Math.PI / 120;
const maxSweep = Math.PI / 2;

export function bindPropellerExposure(rotor) {
  const blades = rotor.children.map(sections);
  const count = blades.reduce((n, rows) => n + rows.length * columns, 0);
  const positions = new BufferAttribute(new Float32Array(3 * count), 3).setUsage(DynamicDrawUsage);
  const colors = new BufferAttribute(new Float32Array(4 * count).fill(1), 4).setUsage(DynamicDrawUsage);
  const normals = new BufferAttribute(new Float32Array(3 * count), 3);
  const indices = [];
  let base = 0;
  for (const rows of blades) {
    for (let row = 0; row < rows.length; row++) {
      for (let j = 0; j < columns; j++) {
        const a = base + j, b = a + columns;
        normals.setZ(a, 1);
        if (row + 1 < rows.length && j + 1 < columns) indices.push(a, b, b + 1, a, b + 1, a + 1);
      }
      base += columns;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('color', colors);
  geometry.setAttribute('normal', normals);
  geometry.setIndex(indices);
  // The tip can rotate into view between frames. Bound the whole disk.
  geometry.boundingSphere = new Sphere(new Vector3(), Math.max(...blades.map(rows => Math.abs(rows.at(-1)[0]))));
  const material = rotor.children[0].material.clone();
  Object.assign(material, { transparent: true, vertexColors: true, depthWrite: false, side: DoubleSide, forceSinglePass: true });
  const sweep = new Mesh(geometry, material);
  sweep.name = 'propeller-exposure';
  sweep.userData.excludeFromHull = true;
  sweep.visible = false;
  sweep.position.copy(rotor.position);
  sweep.receiveShadow = true;
  rotor.parent.add(sweep);
  const eye = new Vector3();

  return (camera, rpm, seconds) => {
    const arc = Math.min(maxSweep, Math.abs(rpm ?? 0) * RAD_PER_RPM * seconds);
    if (arc >= minSweep) rotor.worldToLocal(camera.getWorldPosition(eye));
    // Near edge-on the plane projection is singular. Draw the original
    // twisted solid there, at rest and during paused inspection.
    sweep.visible = arc >= minSweep && Math.abs(eye.z) > .4 * eye.length();
    rotor.visible = !sweep.visible;
    if (!sweep.visible) return;
    sweep.quaternion.copy(rotor.quaternion);
    const slope = eye.x / eye.z;
    let i = 0;
    for (const rows of blades) {
      for (const [y, points] of rows) {
        let halfWidth = 0;
        for (const [x, z] of points) halfWidth = Math.max(halfWidth, Math.abs(x - slope * z));
        const width = 2 * Math.atan2(halfWidth, Math.abs(y));
        const outer = (arc + width) / 2, inner = Math.abs(arc - width) / 2;
        const alpha = Math.min(1, width / arc);
        for (let j = 0; j < columns; j++) {
          const edge = j === 0 || j === columns - 1;
          const angle = edge ? (j ? outer : -outer) : inner * (2 * (j - 1) / plateauSegments - 1);
          positions.setXYZ(i, -y * Math.sin(angle), y * Math.cos(angle), 0);
          colors.setW(i++, edge ? 0 : alpha);
        }
      }
    }
    positions.needsUpdate = colors.needsUpdate = true;
  };
}
