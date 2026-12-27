import { NAGOYA_SPAR } from '../../domain/ren-wing.js';
import { MAX_WING_FOLD } from '../../domain/wing-contact.js';

// The base mesh is shared with Ren. Only replace the TT's two fracture
// targets, leaving the authored twist and unloaded shape intact. modelHull
// reads these same displacements, including the lateral span scale.
const fitted = new WeakMap();
export function fitCantilever(wing) {
  const scale = wing.scale.x, root = NAGOYA_SPAR.root / scale;
  const cos = Math.cos(MAX_WING_FOLD), sin = Math.sin(MAX_WING_FOLD);
  wing.traverse(part => {
    if (!part.isMesh || !part.userData.wingSide) return;
    const source = part.geometry;
    if (fitted.has(source)) {
      part.geometry = fitted.get(source);
      return;
    }
    const geometry = source.clone();
    const { position, normal } = geometry.attributes;
    const targets = geometry.morphAttributes;
    for (const index of [2,3]) {
      const slope = (index === 2 ? sin : -sin) * scale;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), side = Math.sign(x);
        const arm = Math.max(0, Math.abs(x) - root);
        targets.position[index].setXYZ(i, side * arm * (cos - 1), arm * slope, 0);
        // Inverse transpose of the same relative morph, in model space.
        if (!targets.normal) continue;
        const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
        const dx = arm ? (nx - slope * side * ny) / cos : nx;
        const length = Math.hypot(dx,ny,nz) || 1;
        targets.normal[index].setXYZ(i,dx/length-nx,ny/length-ny,nz/length-nz);
      }
    }
    geometry.boundingBox = geometry.boundingSphere = null;
    fitted.set(source,geometry);
    part.geometry = geometry;
  });
}
