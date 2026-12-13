import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { releaseState } from '../src/domain/aircraft-dynamics.js';
import { AIR_DENSITY } from '../src/domain/atmosphere.js';
import { launchProfile } from '../src/domain/flight.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { advanceWake, createWake } from '../src/domain/ren-aerodynamics.js';
import { bladeWindModel } from '../src/domain/ren-blade-wind.js';
import { diskSwirl, rings } from '../src/domain/ren-swirl.js';
import { wakeSize } from '../src/domain/ren-wake.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const profile = aircraftProfile('ren'), plane = profile.propulsion;
const launch = { ...launchProfile(), rotorMode: 'swirl' };
const state = { ...releaseState(launch, true, true, profile), height: 1e6,
  u: plane.speed, w: 0, omega: plane.rpm * RAD_PER_RPM, propellerAngle: 0 };
const model = poweredFlightDynamics(profile, launch, 'calm', 0);
const disk = model.loadsAt(state, 0).disk;
const spin = diskSwirl(plane, AIR_DENSITY, state.u, state.omega, disk);

function near(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' ≠ ' + expected);
}

function power(flow, velocity) {
  return .5 * AIR_DENSITY * Math.PI * velocity *
    flow.reduce((sum, value, i) => sum + rings[i].area * rings[i].meanSquare * value ** 2, 0);
}

test('設計点の半径別トルクを旋回流へ渡し、逆流や風車状態でも余剰動力を超えない', () => {
  const solve = bladeWindModel(plane, AIR_DENSITY, { perStrip: true, resolveSwirl: true });
  const mass = AIR_DENSITY * Math.PI * plane.radius ** 2 * (state.u + disk.induced);
  near(rings.reduce((sum, ring) => sum + ring.area, 0), 1);
  rings.forEach((ring, i) => near(spin[i] * mass * ring.area * ring.meanSquare, disk.ringTorque[i]));
  const stopped = solve(0, state.u);
  for (const axial of [-1.2, 0, .1, 3, 5, 7.2, 9, 12]) {
    for (const rpm of [0, 30, 72, 120, 144, 185]) {
      const omega = rpm * RAD_PER_RPM;
      const load = solve(omega, axial);
      near(load.ringTorque.reduce((a, b) => a + b, 0), -load.shaftTorque);
      const flow = diskSwirl(plane, AIR_DENSITY, axial, omega, load);
      const through = axial + load.induced, far = axial + 2 * load.induced;
      if (Math.min(through, far) <= 0) assert.ok(flow.every(x => x === 0));
      const available = Math.max(0, -load.shaftTorque * omega - load.propulsion - load.thrust * load.induced);
      assert.ok(power(flow, Math.max(through, far)) <= available + 1e-9);
    }
  }
  assert.ok(stopped.shaftTorque > 0 && disk.shaftTorque < 0);
  near(stopped.ringTorque.reduce((a, b) => a + b, 0), -stopped.shaftTorque);
});

test('水平尾翼で失った旋回エネルギーを垂直尾翼で再利用しない', () => {
  const trace = {};
  const d = model.rates(state, 0, 0, 0, undefined, plane.power, trace);
  const behind = trace.verticalSwirl.spin;
  near(trace.tailSwirlW, power(spin, state.u + trace.horizontal) - power(behind, state.u + trace.horizontal));
  assert.ok(trace.finSwirlW > 0 && trace.finSwirlW <= power(behind, state.u + trace.vertical));
  const base = poweredFlightDynamics(profile, { ...launch, rotorMode: 'coupled' }, 'calm', 0);
  const gain = (d.u - base.rates(state, 0, 0, 0).u) * plane.mass * state.u;
  assert.ok(gain > 1 && gain < trace.tailSwirlW + trace.finSwirlW);
  near(trace.tailNormalN, 0);
  assert.ok(trace.finSideN < -1 && d.rollTorque < d.reaction && d.rollTorque > 0);
  const wake = createWake(disk.induced, spin, behind);
  const trim = model.rates({ ...state, wake }, 0, 0, 0);
  assert.ok(trim.wake.slice(wakeSize).every(x => Math.abs(x) < 1e-9));
  near(trim.r, d.r);
  const reversed = createWake(disk.induced, spin.map(x => -x), behind.map(x => -x));
  const opposite = {};
  const mirrored = model.rates({ ...state, wake: reversed }, 0, 0, 0, undefined, plane.power, opposite);
  near(mirrored.r, -trim.r);
  near(mirrored.u, trim.u);
  near(opposite.washRoll, -trace.washRoll);
  // Shaft torque stays fixed. The clutch reaction also depends on body roll acceleration.
  near(mirrored.shaftTorque, trim.shaftTorque);
  assert.ok(mirrored.reaction > 0 && trim.reaction > 0);
});

test('ペダルを切り離しても直前の後流が尾翼に残り、新しい旋回流は遅れて到達する', () => {
  const steady = {};
  model.rates(state, 0, 0, 0, undefined, plane.power, steady);
  const wake = createWake(disk.induced, spin, steady.verticalSwirl.spin);
  const coast = {};
  const d = model.rates({ ...state, inputOmega: 0, wake }, 0, 0, 0, undefined, 0, coast);
  near(d.reaction, 0);
  assert.ok(d.shaftTorque < 0);
  near(coast.finSideN, steady.finSideN);
  near(coast.washRoll, steady.washRoll);

  // Hold the aircraft and axial wash fixed. Start only the tangential wake.
  const cold = { ...state, wake: createWake(disk.induced, true) };
  const trace = {};
  for (let i = 0; i <= 360; i++) {
    const rates = model.rates(cold, i / 120, 0, 0, undefined, plane.power, trace);
    if (i === 0) near(trace.finSideN, 0);
    if (i === 120) assert.ok(trace.finSideN < 0 && trace.finSideN > steady.finSideN);
    cold.wake = advanceWake(cold.wake, rates.wake, 1 / 120);
  }
  near(trace.finSideN, steady.finSideN, .001);
});
