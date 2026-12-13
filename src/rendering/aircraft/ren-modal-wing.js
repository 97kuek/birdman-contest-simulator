import { halfSpan, renWingChord } from '../../domain/ren-wing.js';
import { twistShape } from '../../domain/ren-torsion.js';
import { wingTwistShape } from '../../domain/wing-structure.js';

// On a private copy of the Blender rig, replace the single twist and two
// fracture keys with two rotations and their elastic-axis translations.
// Keep the baked bend, spar centreline and normals. All displacements are
// small-angle derivatives per radian. Never modify the cached aircraft.
export function bindModalWing(root) {
  const halves = [[], []];
  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.userData.wingSide) return;
    const g = mesh.geometry = mesh.geometry.clone();
    const xyz = g.attributes.position;
    const [bend, twist] = g.morphAttributes.position;
    const [bendNormal, twistNormal] = g.morphAttributes.normal;
    const rotations = [twist.clone(), twist.clone()];
    const normals = [twistNormal.clone(), twistNormal.clone()];
    const shifts = [twist.clone(), twist.clone()];
    const zero = twistNormal.clone();
    zero.array.fill(0);
    for (let i = 0; i < xyz.count; i++) {
      const y = Math.min(halfSpan, Math.abs(xyz.getX(i)));
      const baked = wingTwistShape(y / halfSpan);
      const shapes = twistShape(y);
      // The original spar is at 38% chord in the Blender model.
      const chord = renWingChord(y);
      for (let j = 0; j < 2; j++) {
        const gain = baked ? shapes[j] / baked : 0;
        rotations[j].setXYZ(i, 0, twist.getY(i) * gain, twist.getZ(i) * gain);
        normals[j].setXYZ(i, twistNormal.getX(i)*gain, twistNormal.getY(i)*gain, twistNormal.getZ(i)*gain);
        shifts[j].setXYZ(i, 0, chord * shapes[j], 0);
      }
    }
    g.morphAttributes.position = [bend, ...rotations, ...shifts];
    g.morphAttributes.normal = [bendNormal, ...normals, zero, zero];
    mesh.updateMorphTargets();
    halves[Number(mesh.userData.wingSide > 0)].push(mesh);
  });
  return (s, offset, scale) => {
    const shift = .25 + offset - .38;
    for (const [i, parts] of halves.entries()) {
      const side = i ? 'right' : 'left';
      const second = s[side + 'Second'] * scale;
      const first = s[side + 'Twist'] * scale + second;
      for (const part of parts) {
        const w = part.morphTargetInfluences;
        w[0] = s[side + 'Bend'] * scale;
        w[1] = first;
        w[2] = second;
        w[3] = shift * first;
        w[4] = shift * second;
      }
    }
  };
}
