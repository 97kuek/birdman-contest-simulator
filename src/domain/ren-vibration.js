// Small-disturbance experiment with a fixed fuselage. SI units throughout.
// Each half wing has one up-bending and two nose-up twist coordinates.
import { AIR_DENSITY, CRUISE_AIRCRAFT } from './powered-cruise.js';
import { REN_STRUCTURE, renBendStiffness, renLiftArm } from './ren-wing.js';
import { twistShape, twistStiffness } from './ren-torsion.js';
import { gustResponse, wagnerRates, wagnerCorrection } from './ren-wake.js';
import { wingStrips } from './ren-inertia.js';
import { renAerodynamics } from './ren-aerodynamics.js';
import { liftingLine } from './lifting-line.js';
import { GRAVITY } from './units.js';

const plane = CRUISE_AIRCRAFT.ren;
// Local coordinates: bending, two twist modes, heave, pitch and roll
// (positive when this half rises). The fixed rig uses the leading 3x3 block.
const matrix = n => Array.from({ length: n }, () => new Float64Array(n));

export function wingMatrices({ rigidity, offset, cg = .4, radius = .25, damping = .03, speed }, free = false) {
  if (![speed, rigidity, offset, cg, radius, damping].every(Number.isFinite)
      || speed <= 0 || rigidity <= 0 || damping < 0 || radius <= 0)
    throw new RangeError('Invalid vibration inputs');
  const n = free ? 6 : 3;
  const mass = matrix(n), resistance = matrix(n);
  const k = twistStiffness(rigidity);
  const stiffness = [renBendStiffness(plane.mass, GRAVITY), k, 9 * k];
  wingStrips((y, c, bend, dy, volume) => {
    const x = 2 * y / plane.span;
    const dry = REN_STRUCTURE.halfMass * (1 - .8 * x) / .6 * 2 * dy / plane.span;
    const air = AIR_DENSITY * volume;
    const twist = [0, ...twistShape(y)];
    const heave = [bend, 0, 0];
    const at = fraction => twist.map((v, i) => heave[i] + v * (.25 + offset - fraction) * c);
    const centre = at(cg), mid = at(.5), control = at(.75);
    if (free) {
      twist.push(0, 1, 0);
      centre.push(1, renLiftArm + (.25 - cg) * c, y);
      mid.push(1, renLiftArm - .25 * c, y);
      control.push(1, renLiftArm - .5 * c, y);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const spin = twist[i] * twist[j] * c ** 2;
      mass[i][j] += dry * (centre[i] * centre[j] + radius ** 2 * spin)
        + air * (mid[i] * mid[j] + spin / 32);
      resistance[i][j] -= air * speed * control[i] * twist[j];
    }
  });
  // The damping ratios are for isolated coordinates before coupling.
  for (let i = 0; i < 3; i++) {
    resistance[i][i] += 2 * (i ? damping : REN_STRUCTURE.damping) * Math.sqrt(stiffness[i] * mass[i][i]);
  }
  return { mass, resistance, stiffness };
}

function structure(parameters) {
  const { mass, resistance, stiffness } = wingMatrices(parameters);
  // Cholesky factorisation of the symmetric positive definite mass matrix.
  const a = Math.sqrt(mass[0][0]), b = mass[1][0] / a, d = mass[2][0] / a;
  const c = Math.sqrt(mass[1][1] - b*b), e = (mass[2][1] - b*d) / c;
  const f = Math.sqrt(mass[2][2] - d*d - e*e);
  if (!(f > 0)) throw new RangeError('Invalid wing mass matrix');
  function acceleration(state, out, start) {
    const j = start + 3;
    for (let i = 0; i < 3; i++) {
      out[start+i] = state[j+i];
      out[j+i] -= stiffness[i] * state[start+i];
      for (let k = 0; k < 3; k++) out[j+i] -= resistance[i][k] * state[j+k];
    }
    const x = out[j] / a, y = (out[j+1] - b*x) / c;
    out[j+2] = (out[j+2] - d*x - e*y) / (f*f);
    out[j+1] = (y - e*out[j+2]) / c;
    out[j] = (x - b*out[j+1] - d*out[j+2]) / a;
  }
  return { acceleration, mass, stiffness };
}

// Default mass balance, radius of gyration and damping are trial inputs,
// not measured properties. The hull, wire tensions and tail remain fixed.
export function vibrationModel({ speed, rigidity, offset, cg = .4, radius = .25, damping = .03 }) {
  const structureModel = structure({ speed, rigidity, offset, cg, radius, damping });
  const { panels, stations, solve, inducedFactor } = renAerodynamics(plane);
  for (const s of stations) s.speed = speed;
  if (solve() > 1e-9) throw new Error('Wing reference did not converge');
  const strips = stations.map(({ panel, sign, induction, force }) => {
    const { arm, chord, incidence, area, coefficients } = panel;
    const da = 1e-6;
    const plus = coefficients(incidence - induction + da, force.re);
    const minus = coefficients(incidence - induction - da, force.re);
    const [first, second] = twistShape(arm);
    return { first, second, bend: panel.bend, chord, area, start: sign < 0 ? 0 : 6,
      reduced: 2 * speed / chord, liftSlope: (plus.cl - minus.cl) / (2 * da),
      momentSlope: (plus.cm - minus.cm) / (2 * da) };
  });
  // The implicit part of the Jones response uses half the lift slope.
  // Eliminate induction algebraically, with the same coupled lifting line.
  const slopes = panels.map((p, i) => .5 * strips[2*i].liftSlope * p.area / plane.area);
  const induced = liftingLine(panels, plane.span, inducedFactor, undefined, slopes);
  const alpha = new Float64Array(strips.length), lift = alpha.slice(), wash = alpha.slice();
  const pressure = .5 * AIR_DENSITY * speed ** 2;
  // Two Jones states per strip for wing motion, then two Küssner states
  // per strip for the incident gust. No gust is passed through both filters.
  const gustStart = 12 + 2 * strips.length;
  const size = gustStart + 2 * strips.length;
  function derivative(state, out, leftWind = 0, rightWind = 0) {
    out.fill(0);
    for (let i = 0; i < strips.length; i++) {
      const { start: j, bend, first, second, chord, area, liftSlope, reduced } = strips[i];
      const w = 12 + 2*i, g = gustStart + 2*i;
      const angle = first * state[j+1] + second * state[j+2];
      const rate = first * state[j+4] + second * state[j+5];
      const motion = angle + ((.5 - offset) * chord * rate - bend * state[j+3]) / speed;
      const wind = (j ? rightWind : leftWind) / speed;
      const gust = gustResponse(state, out, g, wind, reduced);
      alpha[i] = motion;
      lift[i] = liftSlope * (.5 * motion + wagnerCorrection(state, w, 0) + gust) * area / plane.area;
    }
    induced(lift, wash);
    for (let i = 0; i < strips.length; i++) {
      const { start, bend, first, second, chord, area, liftSlope, momentSlope, reduced } = strips[i];
      const w = 12 + 2*i, g = gustStart + 2*i;
      const change = alpha[i] - wash[i];
      wagnerRates(state, out, w, change, reduced);
      const force = pressure * (plane.area * lift[i] - area * .5 * liftSlope * wash[i]);
      const torque = chord * (offset * force + pressure * area * momentSlope * (change + .5 * (state[g] + state[g+1])));
      out[start+3] += bend * force;
      out[start+4] += first * torque;
      out[start+5] += second * torque;
    }
    structureModel.acceleration(state, out, 0);
    structureModel.acceleration(state, out, 6);
  }
  return { size, derivative, mass: structureModel.mass, stiffness: structureModel.stiffness };
}

// 1-cosine vertical gust. Report the path even when it exits the small
// disturbance range, but never turn that numerical cutoff into a failure.
export function gustTrial(parameters, { hz = 240, duration = 5, left = .02, right = 0, pulse = 1 } = {}) {
  if (!Number.isInteger(hz) || hz < 120 || !(duration > 0 && pulse > 0)
      || ![duration, left, right, pulse].every(Number.isFinite)) throw new RangeError('Invalid gust trial');
  const { size, derivative } = vibrationModel(parameters);
  const x = new Float64Array(size), mid = x.slice();
  const a = x.slice(), b = x.slice(), c = x.slice(), d = x.slice();
  const samples = [], dt = 1 / hz;
  const wind = t => t < pulse ? Math.sin(Math.PI * t / pulse) ** 2 : 0;
  function stage(previous, next, step, gust) {
    for (let i = 0; i < size; i++) mid[i] = x[i] + step * previous[i];
    derivative(mid, next, left * gust, right * gust);
  }
  for (let k = 0; k <= duration * hz; k++) {
    const t = k / hz;
    if (!Number.isFinite(x[0] + x[6]) || Math.max(Math.abs(x[0]), Math.abs(x[6])) > .5
        || Math.max(Math.abs(x[1]) + Math.abs(x[2]), Math.abs(x[7]) + Math.abs(x[8])) > .05)
      return { samples, truncated: true };
    samples.push({ t, leftBend: x[0], leftTwist: x[1] - x[2], rightBend: x[6], rightTwist: x[7] - x[8] });
    const start = wind(t), half = wind(t + dt / 2);
    derivative(x, a, left * start, right * start);
    stage(a, b, dt / 2, half);
    stage(b, c, dt / 2, half);
    stage(c, d, dt, wind(t + dt));
    for (let i = 0; i < size; i++) x[i] += dt / 6 * (a[i] + 2*b[i] + 2*c[i] + d[i]);
  }
  return { samples, truncated: false };
}
