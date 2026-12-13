import { chordMM } from './ren-propeller.js';

// One annulus per 50 mm strip of the two blades. The inner
// annulus includes the unbladed hub. Radius is normalised to the disk.
export const rings = chordMM.slice(1).map((_, i) => {
  const inner2 = i ? ((1 + i) / chordMM.length) ** 2 : 0;
  const outer2 = ((2 + i) / chordMM.length) ** 2;
  return { outer2, area: outer2 - inner2, meanSquare: (outer2 + inner2) / 2 };
});

// Each value is angular velocity times the squared outer radius of
// the whole streamtube. It follows a fluid parcel as the tube contracts.
// Positive rotation takes the lower blade to the right (aft axis).
export function diskSwirl(plane, density, axial, omega, disk) {
  const { induced, thrust, propulsion, shaftTorque, ringTorque } = disk;
  const through = axial + induced, far = axial + 2 * induced;
  const spin = new Float64Array(rings.length);
  if (!(through > 0 && far > 0)) return spin;
  const mass = density * Math.PI * plane.radius ** 2 * through;
  let square = 0;
  for (let i = 0; i < rings.length; i++) {
    const weight = rings[i].area * rings[i].meanSquare;
    spin[i] = ringTorque[i] / (mass * weight);
    square += weight * spin[i] ** 2;
  }
  // The fitted blade polar already includes swirl. Use only its residual
  // power, especially when a tailwind almost cancels the disk flow.
  const available = Math.max(0, -shaftTorque * omega - propulsion - thrust * induced);
  const power = .5 * density * Math.PI * Math.max(through, far) * square;
  if (power > available) {
    const factor = Math.sqrt(available / power);
    for (let i = 0; i < spin.length; i++) spin[i] *= factor;
  }
  return spin;
}

// Integrate the increment over the two possible span intervals in each
// annulus. Two-point Gauss quadrature retains the moment of a linear
// crossflow even when the net force over a symmetric tail is zero.
export function swirlForces(result, force, span, density, axial, normal, incidence, base, swirl, correction = 0) {
  const { radius, centre, offset, direction, spin, start, rate, outflow } = swirl;
  const sums = { force, span, axial, normal, incidence, correction, base, centre, fx: 0, fn: 0, ax: 0, an: 0, covered: 0, firstMoment: 0 };
  result.recovered = 0;
  function evaluate(inner, outer, gradient) {
    sums.fx = sums.fn = sums.ax = sums.an = sums.covered = sums.firstMoment = 0;
    interval(sums, -outer, -inner, gradient);
    interval(sums, inner, outer, gradient);
    return direction * (sums.an - centre * sums.fn);
  }
  let inner = 0;
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i], chord2 = ring.outer2 * radius ** 2 - offset ** 2;
    if (chord2 <= 0) continue;
    const outer = Math.sqrt(chord2);
    const incoming = spin[start + i];
    if (incoming === 0 || axial <= 0) { inner = outer; continue; }
    const flux = density * Math.PI * radius ** 2 * axial * ring.area * ring.meanSquare;
    const angular = incoming * flux;
    const gradient = direction * incoming / radius ** 2;
    const raw = evaluate(inner, outer, gradient);
    // Midpoint angular velocity estimated from the torque slope at this
    // inflow. The background (non-swirling) fin force is handled separately.
    let transfer = 0, share = 0;
    if (angular * raw < 0) {
      const mid = gradient / (1 - raw / (2 * angular));
      const moment = evaluate(inner, outer, mid);
      if (moment * angular < 0) {
        share = Math.min(1, -angular / moment);
        transfer = moment * share;
      }
    }
    // Use the same moment for the tail and the fluid. Limit positive
    // work from the swirl to the kinetic energy removed from this ring.
    const change = transfer / flux;
    const extracted = -transfer * (incoming + change / 2) / radius ** 2;
    result.recovered += extracted;
    if (swirl.steady) spin[i] += change;
    if (outflow) rate[start + rings.length + i] += change * outflow;
    const { fx, fn, ax, an, covered, firstMoment } = sums;
    const work = (covered * base.axial + share * fx) * axial + (covered * base.normal + share * fn) * normal;
    // Only a positive axial flow reaches this branch. At high incidence
    // the linear midpoint approximation can slightly overpredict recovery.
    const loss = work > extracted ? (work - extracted) / axial : 0;
    result.axial += fx * share - loss;
    result.normal += fn * share;
    result.axialMoment += ax * share - (covered ? loss * firstMoment / covered : 0);
    result.normalMoment += an * share;
    inner = outer;
  }
}

function interval(sums, a, b, gradient) {
  const { force, span, axial, normal, incidence, correction, base, centre } = sums;
  const lo = Math.max(-span / 2, centre + a), hi = Math.min(span / 2, centre + b);
  if (lo >= hi) return;
  const half = (hi - lo) / 2, mid = (hi + lo) / 2;
  sums.covered += 2 * half / span;
  sums.firstMoment += 2 * mid * half / span;
  for (let sign = -1; sign <= 1; sign += 2) {
    const arm = mid + sign * half / Math.sqrt(3);
    const local = force(axial, normal + gradient * (arm - centre), incidence, correction);
    const x = (local.axial - base.axial) * half / span;
    const n = (local.normal - base.normal) * half / span;
    sums.fx += x;
    sums.fn += n;
    sums.ax += x * arm;
    sums.an += n * arm;
  }
}
