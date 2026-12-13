import { AIR_DENSITY, CRUISE_AIRCRAFT } from './powered-cruise.js';
import { renAerodynamics } from './ren-aerodynamics.js';
import { RADIANS_PER_DEGREE } from './units.js';

const plane = CRUISE_AIRCRAFT.ren;
const length = plane.span / 2;
const wave = Math.PI / (2 * length);

export const twistShape = y => [Math.sin(wave * y), Math.sin(3 * wave * y)];
export const twistStiffness = rigidity => rigidity * wave ** 2 * length / 2;

// Two clamped-free modes per half wing, sin(ky) and sin(3ky).
// Generalized stiffnesses are GJ k² L/2 and nine times that.
function elasticWing(rigidity, offset, speed) {
  const aero = renAerodynamics(plane);
  const stiffness = twistStiffness(rigidity);
  for (const s of aero.stations) {
    s.speed = speed;
    [s.first, s.second] = twistShape(s.panel.arm);
  }
  // Unperturbed loads define the reference shape at this speed. Retain
  // only increments about it, including the airfoil pitching moment.
  if (aero.solve() > 1e-9) throw new Error('Torsion reference did not converge');
  const reference = aero.stations.map(s => s.force);
  return (angles, input = 0) => {
    for (const s of aero.stations) {
      const j = s.sign < 0 ? 0 : 2;
      s.alpha = s.first * angles[j] + s.second * angles[j + 1] + (j ? 0 : input);
    }
    if (aero.solve() > 1e-9) return;
    const twist = [0, 0, 0, 0];
    let lift = 0;
    for (const [i, s] of aero.stations.entries()) {
      const j = s.sign < 0 ? 0 : 2;
      const deg = (s.panel.incidence + s.alpha - s.induction) / RADIANS_PER_DEGREE;
      if (deg < s.panel.min || deg > s.panel.max) return;
      const change = s.force.lift - reference[i].lift;
      const torque = s.force.acPitch - reference[i].acPitch + offset * s.panel.chord * change;
      twist[j] += torque * s.first / stiffness;
      twist[j + 1] += torque * s.second / (9 * stiffness);
      lift -= s.sign * change;
    }
    return { twist, lift };
  };
}

// Perturb each left mode. Reflection gives the right columns, so equal
// and opposite twists each have a 2x2 aerodynamic feedback matrix A.
function tangent(loads, step) {
  return [0, 1].map(j => {
    const delta = [0, 0, 0, 0];
    delta[j] = step;
    const plus = loads(delta);
    delta[j] = -step;
    const minus = loads(delta);
    if (!plus || !minus) throw new RangeError('Cannot resolve torsion tangent');
    return plus.twist.map((v, i) => (v - minus.twist[i]) / (2 * step));
  });
}

function parity(columns, sign) {
  const gain = (i, j) => columns[j][i] + sign * columns[j][i + 2];
  const a = gain(0, 0), b = gain(0, 1), c = gain(1, 0), d = gain(1, 1);
  const discriminant = (a - d) ** 2 + 4 * b * c;
  const ratio = discriminant < 0 ? 0 : Math.max(0, (a + d + Math.sqrt(discriminant)) / 2);
  const det = (1 - a) * (1 - d) - b * c;
  // Use (I - A)^-1 to accelerate the nonlinear equilibrium iteration.
  function correction(residual) {
    const x = (residual[0] + sign * residual[2]) / 2;
    const y = (residual[1] + sign * residual[3]) / 2;
    return [((1 - d) * x + b * y) / det, (c * x + (1 - a) * y) / det];
  }
  return { ratio, correction };
}

export const incidenceStep = .1 * RADIANS_PER_DEGREE;

// Locally freeze Reynolds numbers for qD. For the finite incidence change
// solve the full nonlinear polar and lifting line at the selected speed.
export function torsionResponse({ rigidity, offset, speed, step = 1e-5, input = incidenceStep }) {
  if (![rigidity, offset, speed, step, input].every(Number.isFinite) || rigidity <= 0 || speed <= 0 || step <= 0)
    throw new RangeError('Invalid torsion inputs');
  const loads = elasticWing(rigidity, offset, speed);
  const columns = tangent(loads, step);
  const even = parity(columns, 1), odd = parity(columns, -1);
  const ratio = Math.max(even.ratio, odd.ratio);
  const result = { symmetric: even.ratio, antisymmetric: odd.ratio, ratio,
    criticalPressure: ratio ? .5 * AIR_DENSITY * speed ** 2 / ratio : Infinity };
  if (ratio >= 1) return result;

  const angles = [0, 0, 0, 0];
  let rigidLiftDifference, previous = Infinity;
  for (let iteration = 0; iteration < 32; iteration++) {
    const state = loads(angles, input);
    if (!state) break;
    const { twist, lift } = state;
    rigidLiftDifference ??= lift;
    const residual = twist.map((v, i) => v - angles[i]);
    const error = Math.max(...residual.map(Math.abs));
    if (error < 1e-10) {
      return { ...result, leftTip: angles[0] - angles[1], rightTip: angles[2] - angles[3],
        rigidLiftDifference, liftDifference: lift };
    }
    // Stay on the nearby equilibrium branch. A nearly singular tangent
    // can jump past stall to an unrelated high-angle solution.
    if (error >= previous) break;
    previous = error;
    const e = even.correction(residual), o = odd.correction(residual);
    for (let i = 0; i < 2; i++) {
      angles[i] += e[i] + o[i];
      angles[i + 2] += e[i] - o[i];
    }
  }
  // Near the limit a local tangent need not describe the finite step.
  return result;
}
