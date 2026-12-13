// Small elastic rotations about the loaded design point, superimposed on
// the ordinary flight solver. This experiment has no ground or impact phase.
import { wingMatrices } from './ren-vibration.js';
import { twistShape } from './ren-torsion.js';
import { CRUISE_AIRCRAFT } from './powered-cruise.js';
import { GRAVITY } from './units.js';

const plane = CRUISE_AIRCRAFT.ren;
const baseAxes = ['normal', 'q', 'p', 'leftTipRate', 'rightTipRate'];
const dot = (v, w) => v[0]*w[0] + v[1]*w[1] + v[2]*w[2] + v[3]*w[3] + v[4]*w[4];

// Factor the four extra coordinates once. The existing five-coordinate
// solver gives M⁻¹ for heave, pitch, roll and the two bending coordinates.
function factor(matrix) {
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j <= i; j++) {
      let v = matrix[i][j];
      for (let k = 0; k < j; k++) v -= matrix[i][k] * matrix[j][k];
      if (i === j && !(v > 0)) throw new RangeError('Invalid coupled inertia');
      matrix[i][j] = i === j ? Math.sqrt(v) : v / matrix[j][j];
    }
  }
  return rhs => {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < i; j++) rhs[i] -= matrix[i][j] * rhs[j];
      rhs[i] /= matrix[i][i];
    }
    for (let i = 3; i >= 0; i--) {
      for (let j = i + 1; j < 4; j++) rhs[i] -= matrix[j][i] * rhs[j];
      rhs[i] /= matrix[i][i];
    }
  };
}

export function twistCoupling(parameters, inertia) {
  const { mass, resistance, stiffness } = wingMatrices({ ...parameters, speed: plane.speed }, true);
  const modes = [1, 2, 1, 2];
  function response(f) {
    const r = inertia.impulseResponse(...f);
    return [r.normal, r.pitch, r.roll, r.left, r.right];
  }
  // A positive roll raises the left wing and lowers the right.
  const column = (matrix, mode, j) => [matrix[3][mode], matrix[4][mode],
    (j < 2 ? 1 : -1) * matrix[5][mode], j < 2 ? matrix[0][mode] : 0, j < 2 ? 0 : matrix[0][mode]];
  const coupling = modes.map((mode, j) => column(mass, mode, j));
  const recoil = coupling.map(response);
  const damping = modes.map((mode, j) => response(column(resistance, mode, j)));
  // Schur complement D - Bᵀ M⁻¹ B. Both wings share the moving fuselage.
  const solve = factor(modes.map((i, a) => modes.map((j, b) =>
    ((a < 2) === (b < 2) ? mass[i][j] : 0) - dot(coupling[a], recoil[b]))));

  return (angular, { twist, twistRate, q }, torque) => {
    const base = baseAxes.map(key => angular[key]);
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 5; i++) base[i] -= damping[j][i] * twistRate[j];
    const rhs = modes.map((mode, i) => {
      const j = i < 2 ? 0 : 2;
      const c = resistance[mode];
      return torque[i] - stiffness[mode] * twist[i] - dot(coupling[i], base)
        - c[1]*twistRate[j] - c[2]*twistRate[j+1] - c[4]*q;
    });
    solve(rhs);
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 4; j++) base[i] -= recoil[j][i] * rhs[j];
      angular[baseAxes[i]] = base[i];
    }
    return rhs;
  };
}

export function freeTorsion(parameters) {
  const { offset } = parameters;
  return (stations, inertia) => {
    const strips = stations.map(s => {
      const { arm, chord, fraction } = s.panel;
      const [first, second] = twistShape(arm);
      return { s, first, second, j: s.sign < 0 ? 0 : 2, control: (.5 - offset) * chord,
        lever: offset * chord, trimLift: plane.mass * GRAVITY * fraction };
    });
    return {
      couple: twistCoupling(parameters, inertia),
      applyIncidence({ twist, twistRate }) {
        for (const { s, first, second, j, control } of strips) {
          const rate = first * twistRate[j] + second * twistRate[j+1];
          s.alpha += first * twist[j] + second * twist[j+1] + Math.atan2(control * rate, s.speed);
        }
      },
      sectionTorques() {
        const torque = [0, 0, 0, 0];
        for (const { s, first, second, j, lever, trimLift } of strips) {
          const moment = s.force.acPitch + lever * (s.force.lift - trimLift);
          torque[j] += first * moment;
          torque[j+1] += second * moment;
        }
        return torque;
      },
    };
  };
}
