import { rings } from './ren-swirl.js';
import { AIR_DENSITY } from './atmosphere.js';
import { bladeElements } from './ren-propeller.js';
import { RADIANS_PER_DEGREE } from './units.js';

// One induced speed for the disk. Sample axial and in-plane motion at
// each band, with positive sweep defined toward the first blade's motion.
const tables = new WeakMap();
const flightStep = RADIANS_PER_DEGREE / 8;
// Narrower bins near the tip, where the wind gradient can be steepest.
// Boundaries in 50 mm strips, counting outwards from the root.
const ends = [6, 11, 15, 19, 23, 26, 28, 30];

function radialBands(plane) {
  const { forces, strips } = bladeElements(plane);
  const bands = [];
  let start = 0;
  for (const end of ends) {
    const begin = start;
    start = end;
    let weight = 0, first = 0;
    for (let j = begin; j < end; j++) {
      const { r, dA } = strips[j];
      // Weight by the rotational part of dynamic pressure.
      weight += r * r * dA;
      first += r * r * r * dA;
    }
    // Tabulate raw section loads BEFORE induction, not independently
    // solved disks. Resolve lift and loss in the tip velocity basis.
    const nodes = [];
    function node(index) {
      const angle = index * flightStep - Math.PI / 2;
      const c = Math.cos(angle), s = Math.sin(angle);
      const { thrust, torque, moment, tangent } = forces(c / plane.radius, s, begin, end);
      return nodes[index] = {
        lift: thrust * c + torque / plane.radius * s,
        drag: torque / plane.radius * c - thrust * s,
        moment, tangent,
      };
    }
    bands.push({ r: first / weight, nodes, node, exact: (omega, axial) => forces(omega, axial, begin, end) });
  }
  return bands;
}

export function bladeWindModel(plane, density, { direct = false, perStrip = direct, resolveSwirl = false } = {}) {
  const lastNode = Math.round(Math.PI / flightStep);
  if (!perStrip && !tables.has(plane)) tables.set(plane, radialBands(plane));
  const rotor = perStrip ? bladeElements(plane) : null;
  const bands = rotor?.strips ?? tables.get(plane);
  const stripLoad = { thrust: 0, tangent: 0 };
  const winds = new Float64Array(2 * bands.length);
  const sweeps = new Float64Array(winds.length);
  const tangentials = perStrip && new Float64Array(winds.length);
  if (resolveSwirl && (!perStrip || bands.length !== rings.length)) {
    throw new Error('Swirl requires a complete radial blade grid');
  }
  const radius = plane.radius;
  // Section areas include both blades. Each sampled side gets half.
  const scale = .5 * density / AIR_DENSITY;
  const mass = 2 * density * Math.PI * radius ** 2;

  // The grouped wind sampler returns an axial speed. Oblique samples
  // carry both components and need one radius per strip for local spin.
  return (omega, hub, flowAt, exposure, transverse = 0) => {
    if (exposure && !perStrip) throw new Error('Blade exposure requires per-strip sampling');
    const tip = omega * radius;
    let spread = transverse;
    for (let i = 0; i < bands.length; i++) {
      for (let blade = 0; blade < 2; blade++) {
        if (exposure && !exposure[blade][i]) continue;
        const r = blade ? -bands[i].r : bands[i].r;
        const sample = flowAt ? flowAt(r) : hub;
        const axial = typeof sample === 'number' ? sample : sample.axial;
        const sweep = typeof sample === 'number' ? 0 : sample.sweep;
        if (sweep && !perStrip) throw new Error('Oblique inflow requires per-strip sampling');
        const j = 2*i + blade;
        winds[j] = axial;
        sweeps[j] = blade ? -sweep : sweep;
        // The retreating blade may see locally reversed flow at its root.
        if (perStrip) tangentials[j] = omega * bands[i].r + sweeps[j];
        spread = Math.max(spread, Math.abs(axial - hub), Math.abs(sweep));
      }
    }
    if (spread < 1e-10 && !resolveSwirl && !direct && !exposure) return null; // Use the axisymmetric polar.
    // Reuse only within this disk solve. The returned loads may be cached.
    const ringTorque = resolveSwirl && new Float64Array(rings.length);
    function integrate(induced) {
      if (ringTorque) ringTorque.fill(0);
      let thrust = 0, torque = 0, moment = 0, propulsion = 0, tangent = 0;
      for (let i = 0; i < winds.length; i++) {
        const band = bands[i >> 1], axial = winds[i] + induced;
        const fraction = exposure ? exposure[i % 2][i >> 1] : 1;
        if (!fraction) continue;
        let force, load, arm, side;
        if (perStrip) {
          rotor.sectionLoad(band, tangentials[i], axial, stripLoad);
          force = fraction * stripLoad.thrust;
          side = fraction * stripLoad.tangent;
          arm = band.r * force;
          load = -band.r * side;
        } else if (direct || tip < 0) {
          const exact = band.exact(omega, axial);
          force = fraction * exact.thrust;
          load = fraction * exact.torque;
          arm = fraction * exact.moment;
          side = fraction * exact.tangent;
        } else {
          const u = tip ? (Math.atan2(axial, tip) + Math.PI / 2) / flightStep : (axial < 0 ? 0 : lastNode);
          const index = Math.min(Math.floor(u), lastNode - 1);
          const a = band.nodes[index] ?? band.node(index);
          const b = band.nodes[index+1] ?? band.node(index+1);
          const f = u - index;
          const lift = a.lift + f * (b.lift - a.lift);
          const drag = a.drag + f * (b.drag - a.drag);
          const square = tip * tip + axial * axial, speed = fraction * Math.sqrt(square);
          force = speed * (tip * lift - axial * drag);
          load = radius * speed * (axial * lift + tip * drag);
          arm = fraction * square * (a.moment + f * (b.moment - a.moment));
          side = fraction * square * (a.tangent + f * (b.tangent - a.tangent));
        }
        thrust += force;
        torque += load;
        if (ringTorque) ringTorque[i >> 1] += scale * load;
        moment += i % 2 ? -arm : arm;
        tangent += i % 2 ? -side : side;
        propulsion += force * winds[i] + side * sweeps[i];
      }
      return { induced, ringTorque, thrust: scale * thrust, shaftTorque: -scale * torque,
        moment: scale * moment, tangent: scale * tangent, propulsion: scale * propulsion };
    }

    // Bracket the low-induction windmill branch or the static continuation
    // in reverse flow. Use a safeguarded secant step in the flight solver.
    const free = integrate(0);
    if (!free.thrust) return free;
    let last = 0, residual = free.thrust;
    const sign = Math.sign(residual);
    const bound = Math.abs(hub) + Math.abs(tip) + spread;
    let lo = 0, hi = bound;
    if (hub > 0 && sign < 0 && 8 * transverse ** 2 <= hub ** 2) {
      // First turning point of v * hypot(hub - v, transverse). Prefer
      // the weak windmill root if it exists, including axial flow.
      hi = (3 * hub - Math.sqrt(hub ** 2 - 8 * transverse ** 2)) / 4;
    }
    const windmillLimit = hi;
    // Seed with the disk momentum solution for the uninduced blade load.
    const speed = Math.max(0, hub);
    const estimate = (Math.sqrt(speed ** 2 + 4 * Math.abs(residual) / mass) - speed) / 2;
    let v = direct ? hi / 2 : Math.min(hi, estimate);
    for (let i = 0; i < 40; i++) {
      const result = integrate(sign * v);
      // Glauert oblique disk speed. In reverse inflow retain the static
      // continuation rather than extrapolating the powered branch.
      const through = hub > 0 ? hub + sign * v : v;
      const speedAtDisk = transverse ? Math.sqrt(through ** 2 + transverse ** 2) : Math.abs(through);
      const error = result.thrust - mass * sign * v * speedAtDisk;
      if (hi === windmillLimit && sign * error > 0 && hi - v < 1e-11) hi = bound;
      if (Math.abs(error) < 1e-8 || hi - lo < 1e-11) return result;
      if (sign * error > 0) lo = v;
      else hi = v;
      const next = v - error * (v - last) / (error - residual);
      last = v;
      residual = error;
      v = !direct && next > lo && next < hi ? next : (lo + hi) / 2;
    }
    return integrate(sign * v);
  };
}
