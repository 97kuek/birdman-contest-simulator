import { Color, DoubleSide, MathUtils, MeshStandardMaterial } from 'three';
import { profile } from '../crew-study/carrier/profiles.js';
import { paintedParts } from '../painted-parts.js';
import { matchingParts } from './model.js';

const parts = new WeakMap();
const knit = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: .82 });
const bell = (offset, width) => Math.exp(-((offset / width) ** 2));

// The two aircraft use the same rig. Share sculpted legs and cache team
// colours separately without writing to the Blender template.
function geometryFor(source, team, build) {
  if (!parts.has(source)) parts.set(source, new Map());
  const variants = parts.get(source);
  if (!variants.has(team)) variants.set(team, build());
  return variants.get(team);
}

// In the shared Blender bind pose, +Y is the front of both legs and -Z
// runs from hip to heel. Sculpt in mm, before the existing IK and skinning.
// The hollow behind the knee must stay clear at full crank compression.
function shapeLeg(source) {
  const geometry = source.clone();
  const { position: p, color } = geometry.attributes;
  for (let i = 0; i < p.count; i++) {
    const side = Math.sign(p.getX(i));
    const x = Math.abs(p.getX(i)) * 1000 - 112;
    const y = p.getY(i) * 1000 - 169;
    const z = -p.getZ(i) * 1000 - 535;
    const front = MathUtils.smoothstep(y, 0, 47);
    if (!front || z <= -155 || z >= 277) continue;
    // Teardrop of the inner quadriceps, slightly asymmetric patella,
    // then a shallow groove either side of the patellar tendon.
    const quad = bell(z + 75, 47) * bell(x + 31, 23);
    const cap = bell(z + 3, 33) * bell(x + 3, 30);
    const hollow = bell(z - 29, 32) * bell(Math.abs(x) - 27, 13);
    const ridge = bell(z - 105, 90) * bell(x - 8, 17);
    const crest = bell(z + 5, 30) * bell(x, 13);
    const relief = 3.8 * quad + 2 * cap - 2 * crest - 1.6 * hollow + 2 * ridge;
    p.setY(i, p.getY(i) + front * relief * .001);
    p.setX(i, p.getX(i) + side * front * (.0015 * cap - .002 * quad));
    const fold = bell(z + 41 - .009 * x * x, 18);
    const light = 1 + front * (.055 * quad + .11 * cap - .105 * hollow - .11 * fold);
    color.setXYZ(i, Math.min(1, color.getX(i) * light),
      Math.min(1, color.getY(i) * light), Math.min(1, color.getZ(i) * light));
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function stripeSock(source, team) {
  const geometry = source.clone();
  const { position: p, color } = geometry.attributes;
  const stripe = new Color(team.sea);
  for (let i = 0; i < p.count; i++) {
    const station = -p.getZ(i) * 1000;
    if (station > 864 && station < 872) color.setXYZ(i, stripe.r, stripe.g, stripe.b);
  }
  return geometry;
}

// Preserve the original carbon contact surface, toe vents and ankle joint.
// Seat both straps above the tongue and separate the rear reflector from
// the flat end of the heel. Batch the four primitives into one per foot.
function makeShoe(pieces, team) {
  const { paint, line, finish } = paintedParts();
  const shell = new Color(team.navy).getHex();
  const tape = new Color(team.sea).getHex();
  const flash = new Color(team.mint).getHex();
  for (const piece of pieces) {
    const geometry = piece.geometry.clone();
    const p = geometry.attributes.position;
    switch (piece.material.name) {
      case 'Carbon tread':
        paint(geometry, (x, y) => y > .03 ? 0x405467 : shell);
        break;
      case 'Shoe | slate textile':
        paint(geometry, (x, y, z) => z > .081 && y > .065 ? shell : y < .025 ? 0xb5cdd6 : 0xfffbee);
        break;
      case 'Shoe | hook-and-loop':
        for (let i = 0; i < p.count; i++) {
          p.setX(i, p.getX(i) * (1 - .12 * (1 - MathUtils.smoothstep(p.getY(i), .014, .033))));
          p.setY(i, p.getY(i) + .008 * MathUtils.smoothstep(p.getY(i), .024, .061));
        }
        geometry.computeVertexNormals();
        paint(geometry, (x, y, z) => z > .04 ? tape : shell);
        break;
      case 'Shoe | heel reflector':
        for (let i = 0; i < p.count; i++)
          if (p.getZ(i) > .17) p.setZ(i, p.getZ(i) + .001);
        paint(geometry, flash);
        break;
      default:
        paint(geometry, piece.material.color.getHex());
    }
  }
  // Padded heel collar. The two upper seams stay clear of the ankle pivot.
  line(shell, .004, [[-.029,.054,.078],[-.031,.058,.118],[-.024,.067,.154],
    [0,.077,.166],[.024,.067,.154],[.031,.058,.118],[.029,.054,.078]], 18);
  return finish();
}

export function dressCyclist(root, id) {
  const pilot = root.getObjectByName('pilot');
  if (pilot.getObjectByProperty('material', knit)) return;
  const team = profile(10, id);
  pilot.traverse(part => {
    if (!part.isSkinnedMesh) return;
    const source = part.geometry;
    if (part.material.name === 'skin') part.geometry = geometryFor(source, null, () => shapeLeg(source));
    if (part.material.name === 'Sock | ivory knit') part.geometry = geometryFor(source, id, () => stripeSock(source, team));
  });
  for (const shoe of matchingParts(pilot, 'cycling-shoe')) {
    const pieces = shoe.children.filter(part => part.isMesh);
    const [foot, ...rest] = pieces;
    foot.geometry = geometryFor(foot.geometry, id, () => makeShoe(pieces, team));
    foot.material = knit;
    shoe.remove(...rest);
  }
}
