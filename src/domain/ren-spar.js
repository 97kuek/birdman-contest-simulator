// Half-wing load recovery. Positive force is up, positive bending raises
// the tip. The assumed material data affect diagnostics only.
import { wingGripSpan } from './runway-support.js';
import { wingStrips } from './ren-inertia.js';
import { runwayLine, assessRenStrength, halfSpan, panelGeometry, renLiftArm, renPanels, REN_STRUCTURE, cantileverCut,
  renSparHeight, renSparOutboardSlope } from './ren-wing.js';

const pickup = REN_STRUCTURE.wireStation;
const tubes = [[0, .110], [.4, .100], [4.6, .080], [8.7, .070], [12.7, .040]];
const wireArea = Math.PI * .002 ** 2 / 4;
const stations = [...tubes.map(([y]) => y), pickup, halfSpan].sort((a, b) => a - b);

// Five panel forces, dry and apparent-mass terms, and two cord attachment points.
// Integrate each influence once, independently of weather and aircraft state.
const dry = renPanels.length, air = dry + 3, line = air + 4, retrieval = line + 1, size = retrieval + 1;
const row = () => new Float64Array(size);
function dot(weights, loads) {
  let sum = 0;
  for (let i = 0; i < size; i++) sum += weights[i] * loads[i];
  return sum;
}

// Walk inward only once. Each cut needs just the outboard sum and first
// moment of each inertia term. Split at every section and wire attachment.
const integration = [], subdivisions = 32;
for (let i = 1; stations[i] <= pickup; i++) {
  const start = stations[i - 1], width = (stations[i] - start) / subdivisions;
  for (let j = 0; j < subdivisions; j++) integration.push({ y: start + (j + .5) * width, width });
}

function buildCuts() {
  const locations = [...stations, cantileverCut, ...integration.map(s => s.y)];
  const strips = [];
  wingStrips((arm, chord, bend, width, volume) => {
    const dm = REN_STRUCTURE.halfMass * (1 - .8 * arm / halfSpan) * width / (.6 * halfSpan);
    strips.push({ arm, terms: [dm, dm * arm, dm * bend,
      volume, volume * arm, volume * bend, volume * (renLiftArm - chord / 4)] });
  });
  const cuts = new Map(), sum = row(), first = row();
  for (const y of locations.sort((a, b) => b - a)) {
    while (strips.length && strips.at(-1).arm > y) {
      const { arm, terms } = strips.pop();
      for (let i = dry; i < line; i++) {
        sum[i] += terms[i - dry];
        first[i] += arm * terms[i - dry];
      }
    }
    const shear = sum.slice(), moment = row();
    for (let i = dry; i < line; i++) moment[i] = first[i] - y * sum[i];
    shear[line] = y < runwayLine.station ? 1 : 0;
    moment[line] = Math.max(0, runwayLine.station - y);
    shear[retrieval] = y < wingGripSpan ? 1 : 0;
    moment[retrieval] = Math.max(0, wingGripSpan - y);
    renPanels.forEach((panel, i) => {
      if (y >= panel.end) return;
      const outer = y <= panel.start ? panel : panelGeometry(y, panel.end);
      shear[i] = outer.fraction / panel.fraction;
      moment[i] = shear[i] * (outer.arm - y);
    });
    cuts.set(y, { shear, moment });
  }
  return cuts;
}

const influences = buildCuts();
const root = influences.get(0), outer = influences.get(pickup);

// Unit-load method on a clamped, initially curved spar. The lower hardpoint
// follows the mesh in the front view. Slack is extra unstretched length (m).
export function createRenSpar({ sparE = 70e9, thickness = .001, wireE = 100e9, slack = 0 } = {}) {
  if (![sparE, thickness, wireE].every(x => Number.isFinite(x) && x > 0)
    || thickness >= tubes.at(-1)[1] / 2 || !Number.isFinite(slack)) throw new RangeError('Invalid spar inputs');
  const anchorY = .05, anchorHeight = -.27;
  const span = pickup - anchorY, height = renSparHeight(pickup) - anchorHeight;
  const length = Math.hypot(span, height), horizontal = span / length, vertical = height / length;
  function section(y) {
    const diameter = tubes.findLast(([start]) => y >= start)[1];
    const bore = diameter - 2 * thickness;
    const area = Math.PI * (diameter ** 2 - bore ** 2) / 4;
    const second = Math.PI * (diameter ** 4 - bore ** 4) / 64;
    const slope = renSparOutboardSlope(y), arc = Math.hypot(1, slope);
    const sin = slope / arc, cos = 1 / arc;
    const lever = y < pickup ? (pickup - y) * vertical - (renSparHeight(pickup) - renSparHeight(y)) * horizontal : 0;
    const compression = y < pickup ? horizontal * cos + vertical * sin : 0;
    return { y, diameter, area, second, sin, arc, lever, compression, ...influences.get(y) };
  }

  const extension = row();
  let compliance = length / (wireE * wireArea);
  for (const { y, width } of integration) {
    const s = section(y);
    const bending = width * s.arc * s.lever / (sparE * s.second);
    const axial = width * s.arc * s.compression / (sparE * s.area);
    compliance += bending * s.lever + axial * s.compression;
    for (let k = 0; k < size; k++) extension[k] += bending * s.moment[k] + axial * s.sin * s.shear[k];
  }
  function tension(loads) {
    return Math.max(0, (dot(extension, loads) - slack) / compliance);
  }
  const cuts = stations.map(section);
  function inspect(loads) {
    const force = tension(loads);
    return { tension: force, wireStress: force / wireArea, wireVertical: force * vertical,
      sections: cuts.map(s => {
        const bending = dot(s.moment, loads) - force * s.lever;
        const up = dot(s.shear, loads) - (s.y < pickup ? force * vertical : 0);
        const axial = s.sin * dot(s.shear, loads) - force * s.compression;
        const stress = bending * s.diameter / (2 * s.second);
        return { y: s.y, diameter: s.diameter, up, bending, axial,
          upperPa: axial / s.area - stress, lowerPa: axial / s.area + stress };
      }) };
  }
  return { tension, inspect };
}

export const renSpar = createRenSpar();

export function recoverRenLoads(loads, motion, gravity, speedTimesQ, density, scale = 1, cantilever = false) {
  // Influence rows use the reference span. Scale distributed masses with
  // their strip widths, and the roll acceleration with the physical arm.
  density *= scale;
  function recover(f, roll, tip) {
    roll *= scale;
    f[line] = -(loads.pull ?? 0);
    f[dry] = (-motion.normal - gravity) * scale;
    f[dry + 1] = -roll * scale;
    f[dry + 2] = -tip * scale;
    f[air] = density * (speedTimesQ - motion.normal);
    f[air + 1] = -density * roll;
    f[air + 2] = -density * tip;
    f[air + 3] = -density * motion.q;
  }
  const s = loads.structure, l = loads.left.forces, r = loads.right.forces;
  l[retrieval] = -(loads.left.cordZ ?? 0);
  r[retrieval] = -(loads.right.cordZ ?? 0);
  recover(l, motion.p, motion.leftTipRate);
  recover(r, -motion.p, motion.rightTipRate);
  s.leftSupport = dot(root.shear, l);
  s.rightSupport = dot(root.shear, r);
  const cut = cantilever ? influences.get(cantileverCut) : outer;
  s.leftMoment = dot(cut.moment, l) * scale;
  s.rightMoment = dot(cut.moment, r) * scale;
  s.leftTension = cantilever ? 0 : renSpar.tension(l);
  s.rightTension = cantilever ? 0 : renSpar.tension(r);
  assessRenStrength(s);
}
