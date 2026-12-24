import { Vector3 } from 'three';

// A sparse height cache for orbit cameras only. Sample each shared geometry
// once and only around the part of the lake reachable by the orbit controls.
export function sceneryCeiling(group) {
  const heights = new Map(), seen = new WeakSet();
  const cell = 32;
  const key = (x, z) => 1024 * x + z;
  function record(x, y, z) {
    if (y <= 0 || Math.abs(x) > 6000 || Math.abs(z) > 6000) return;
    const id = key(Math.floor(x/cell), Math.floor(z/cell));
    if (y > (heights.get(id) ?? 0)) heights.set(id, y);
  }
  function include(root) {
    root.updateWorldMatrix(true, true);
    const v = new Vector3();
    root.traverse(mesh => {
      if (!mesh.isMesh || seen.has(mesh.geometry) || mesh.isInstancedMesh) return;
      seen.add(mesh.geometry);
      const points = mesh.geometry.attributes.position;
      if (!points) return;
      for (let i = 0; i < points.count; i++) {
        v.fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld);
        record(v.x, v.y, v.z);
      }
    });
  }
  include(group);
  return {
    include,
    at(x, z) {
      const a = Math.floor(x/cell), b = Math.floor(z/cell);
      let highest = 0;
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        const y = heights.get(key(a+i, b+j));
        if (!y) continue;
        const dist = Math.max(0, Math.hypot(x/cell-a-i-.5, z/cell-b-j-.5) - .8);
        highest = Math.max(highest, (y + 3) * Math.max(0, 1 - dist*.54));
      }
      return highest;
    },
  };
}

// Avoid the long wing and rear boom even when looking almost along the span.
export function clearAirframe(point, span) {
  const wing = Math.abs(point.x) < span * .53 && Math.abs(point.z) < 1.35;
  const tail = Math.abs(point.x) < 1.6 && point.z > 0 && point.z < span * .36;
  if (wing || tail) point.y = Math.max(point.y, 1.65 + .055 * Math.abs(point.x));
  return point;
}
