import test from 'node:test';
import assert from 'node:assert/strict';
import { renAerodynamics } from '../src/domain/ren-aerodynamics.js';
import { AIR_DENSITY, CRUISE_AIRCRAFT } from '../src/domain/powered-cruise.js';
import { torsionResponse, incidenceStep } from '../src/domain/ren-torsion.js';
import { RADIANS_PER_DEGREE } from '../src/domain/units.js';

const trial = { speed: 7.2, rigidity: 2000, offset: .10 };
const near = (a, b, tolerance) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);

// Compare against direct iteration of the strip compliance matrix.
// No reflection symmetry, tangent matrix or acceleration in this solver.
function direct({ speed, rigidity, offset }) {
  const plane = CRUISE_AIRCRAFT.ren;
  const { stations, solve } = renAerodynamics(plane);
  const tip = plane.span / 2;
  const waves = [Math.PI / plane.span, 3 * Math.PI / plane.span];
  for (const s of stations) s.speed = speed;
  solve();
  const reference = stations.map(s => s.force);
  const torque = new Float64Array(stations.length);
  function twist(sign, y) {
    let angle = 0;
    for (const [i, s] of stations.entries()) {
      if (s.sign !== sign) continue;
      for (const w of waves) {
        angle += 2 * torque[i] * Math.sin(w * s.panel.arm) * Math.sin(w * y) / (rigidity * tip * w ** 2);
      }
    }
    return angle;
  }
  let rigidLiftDifference;
  for (let k = 0; k < 500; k++) {
    for (const s of stations) s.alpha = twist(s.sign, s.panel.arm) + (s.sign < 0 ? incidenceStep : 0);
    assert.ok(solve() < 1e-9);
    let liftDifference = 0, change = 0;
    for (const [i, s] of stations.entries()) {
      const lift = s.force.lift - reference[i].lift;
      const next = s.force.acPitch - reference[i].acPitch + lift * s.panel.chord * offset;
      change = Math.max(change, Math.abs(next - torque[i]));
      torque[i] = next;
      liftDifference -= lift * s.sign;
    }
    rigidLiftDifference ??= liftDifference;
    if (change < 1e-11) return { leftTip: twist(-1, tip), rightTip: twist(1, tip), liftDifference, rigidLiftDifference };
  }
  assert.fail('Direct solver did not converge');
}

test('Coupled static torsion agrees with direct strip compliance on both wings', () => {
  for (const params of [trial, { ...trial, speed: 8.5 }, { ...trial, offset: -.1 }]) {
    const fast = torsionResponse(params);
    const slow = direct(params);
    for (const key of Object.keys(slow)) near(fast[key], slow[key], key.includes('Tip') ? 1e-9 : 1e-6);
  }
  const response = torsionResponse(trial);
  assert.ok(response.leftTip > response.rightTip && response.rightTip > 0);
  assert.ok(response.liftDifference > response.rigidLiftDifference);
  const forward = torsionResponse({ ...trial, offset: -.1 });
  assert.ok(forward.leftTip < 0 && forward.liftDifference < forward.rigidLiftDifference);
});

test('Static feedback scales inversely with GJ and resolves both parities', () => {
  const half = torsionResponse({ ...trial, rigidity: 1000 });
  const full = torsionResponse(trial);
  assert.ok(full.symmetric > full.antisymmetric && full.antisymmetric > 0);
  near(full.ratio * full.criticalPressure, .5 * AIR_DENSITY * trial.speed ** 2, 1e-10);
  for (const mode of ['symmetric', 'antisymmetric']) {
    near(half[mode], 2 * full[mode], 1e-10);
    for (const step of [1e-6, 1e-4]) near(torsionResponse({ ...trial, step })[mode], full[mode], 1e-6);
  }
  assert.ok(half.ratio > 1);
  assert.equal(half.leftTip, undefined);
  assert.equal(half.liftDifference, undefined);
});

test('Reference shape, reversed incidence and rigid limit preserve signs and units', () => {
  const zero = torsionResponse({ ...trial, input: 0 });
  for (const key of ['leftTip', 'rightTip', 'liftDifference']) near(zero[key], 0, 1e-10);
  near(incidenceStep, .1 * RADIANS_PER_DEGREE, 1e-14);
  const reversed = torsionResponse({ ...trial, input: -incidenceStep });
  assert.ok(reversed.leftTip < 0 && reversed.liftDifference < 0);
  const fixed = torsionResponse({ ...trial, rigidity: 1e14 });
  near(fixed.leftTip, 0, 1e-10);
  near(fixed.liftDifference, fixed.rigidLiftDifference, 1e-8);
});

test('Trial rejects invalid inputs and suppresses unresolved finite twists', () => {
  for (const bad of [{ rigidity: 0 }, { speed: 0 }, { step: 0 }, { input: Infinity }, { offset: NaN }])
    assert.throws(() => torsionResponse({ ...trial, ...bad }), RangeError);
  const large = torsionResponse({ ...trial, input: 25 * RADIANS_PER_DEGREE });
  assert.ok(large.ratio < 1);
  assert.equal(large.leftTip, undefined);
  for (const speed of [3, 7.2, 16]) for (const rigidity of [500, 6000]) for (const offset of [-.1, 0, .2]) {
    const result = torsionResponse({ speed, rigidity, offset });
    assert.ok(Number.isFinite(result.ratio) && result.criticalPressure > 0);
    if (result.leftTip !== undefined) assert.ok(Object.values(result).every(x => !Number.isNaN(x)));
  }
});
