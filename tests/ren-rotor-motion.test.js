import assert from 'node:assert/strict';
import test from 'node:test';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { releaseState } from '../src/domain/aircraft-dynamics.js';
import { advanceState, launchProfile, STEPS_PER_SECOND } from '../src/domain/flight.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { propInertia, propTurnsPerCrank } from '../src/domain/ren-drive.js';
import { legModel } from '../src/domain/ren-legs.js';
import { renInertia } from '../src/domain/ren-inertia.js';
import { rotorGyro, shaftCoupling } from '../src/domain/ren-rotor-motion.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const profile = aircraftProfile('ren'), plane = profile.propulsion;
const trim = plane.rpm * RAD_PER_RPM, dt = 1 / STEPS_PER_SECOND;
const inertia = renInertia(profile);
const unit = inertia.impulseResponse(0, 0, 1);
const shaft = shaftCoupling(inertia);
const near = (value, expected, tolerance = 1e-10) =>
  assert.ok(Math.abs(value - expected) < tolerance, value + ' vs ' + expected);

test('絶対回転速度でジャイロ反力を求め、ピッチとヨーの間で仕事を相殺する', () => {
  for (const p of [-.2, 0, .2]) for (const q of [-.3, .1]) for (const r of [-.15, .15]) {
    const { pitch, yaw } = rotorGyro({ p, q, r, omega: trim });
    near(pitch, propInertia * (trim - p) * r);
    near(yaw, -propInertia * (trim - p) * q);
    near(q * pitch + r * yaw, 0);
  }
});

test('軸だけを取り出して角運動量とエネルギーを検算し、再接続の瞬間も反力を二重に加えない', () => {
  // Only the unit roll mode is excited. Its kinetic energy, including
  // the two bending modes and apparent mass, is p²/(2 * unit.roll).
  function energy(s) {
    const leg = legModel(s.crankAngle, propTurnsPerCrank)(0);
    return .5 * (s.p ** 2 / unit.roll + propInertia * (s.omega - s.p) ** 2 +
      leg.inertia * s.inputOmega ** 2) + leg.potential;
  }
  for (const inputOmega of [0, trim - .1, trim]) for (const watts of [203, 300]) {
    const state = { omega: trim, inputOmega, p: .05, crankAngle: .3, propellerAngle: 0, activation: 1 };
    const shaftTorque = -plane.power / trim;
    const angular = { p: 0, leftTipRate: 0, rightTipRate: 0 };
    const { reaction } = shaft.accelerate(state, angular, shaftTorque, watts);
    const next = { p: state.p + dt * angular.p, leftTipRate: dt * angular.leftTipRate,
      rightTipRate: dt * angular.rightTipRate };
    shaft.step(state, next, { shaftTorque, reaction, watts }, dt);
    const impulse = (next.p - state.p) / unit.roll;
    near(impulse, propInertia * (next.omega - state.omega - (next.p - state.p)) - dt * shaftTorque);
    near(next.leftTipRate, unit.left * impulse);
    near(next.rightTipRate, unit.right * impulse);
    if (!inputOmega) {
      near(impulse, 0);
      assert.ok(next.inputOmega < next.omega);
    } else {
      assert.ok(impulse > 0);
      near(next.inputOmega, next.omega);
    }
    // At re-engagement roll acceleration changes inside the step.
    // Integrate p(t) from angular momentum instead of averaging endpoints.
    const travel = (next.propellerAngle + unit.roll * shaftTorque * dt ** 2 / 2 +
      unit.roll * propInertia * state.omega * dt) / (1 + unit.roll * propInertia) - dt * state.p;
    near(energy(next) - energy(state), shaftTorque * travel + next.workRate * dt, 1e-8);
  }
});

test('巡航出力を伝えると右に傾き、休脚中は機体がロールしても自由回転の絶対角運動量を保つ', () => {
  const launch = { ...launchProfile(), rotorMode: 'coupled' };
  const model = poweredFlightDynamics(profile, launch, 'calm', 0);
  const state = { ...releaseState(launch, true, true, profile), u: plane.speed, w: 0,
    omega: trim, inputOmega: trim, propellerAngle: 0 };
  const driven = model.rates(state, 0, 0, 0, undefined, plane.power);
  assert.ok(driven.p > 0 && driven.reaction > 0);
  near(driven.reaction, propInertia * (driven.omega - driven.p) - driven.shaftTorque);
  const rested = { ...state, inputOmega: 0, p: -.1, bank: .08, q: .1 };
  const rates = model.rates(rested, 0, 0, 0, undefined, 0);
  near(rates.reaction, 0);
  const next = advanceState(rested, rates, dt, 0);
  near(propInertia * (next.omega - next.p - rested.omega + rested.p), dt * rates.shaftTorque);
  near(next.inputOmega, 0);
});
