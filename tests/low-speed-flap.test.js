import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { flaperonDegrees } from '../src/domain/flaperon.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const plane = aircraftProfile('nagoya');
const level = {
  u: 6, v: 0, w: 0, p: 0, q: 0, r: 0, pitch: 0, bank: 0, heading: 0, right: 0,
  forward: 0, height: 100, omega: plane.propulsion.rpm * RAD_PER_RPM, elevatorDeg: 0,
};
const model = (profile, headwind = 0) => poweredFlightDynamics(profile, { edgeForward: 0, edgeRight: 0 },
  'calm', 0, () => ({ headwind, updraft: 0 }));

test('名大TTの低速フラップは両端で滑らかに格納し、差動舵角を保つ', () => {
  for (const side of [-1, 1]) {
    const flap = speed => flaperonDegrees(0, side, speed);
    assert.deepEqual([0, 6, 7, 8, 9, undefined].map(flap), [4, 4, 2, 0, 0, 0]);
    assert.ok(4 - flap(6.01) < .001 && flap(7.99) < .001);
    for (const speed of [5, 7, 8.5]) {
      assert.equal(flaperonDegrees(side * plane.rudderLimitDeg, side, speed), flap(speed) - 8);
      assert.equal(flaperonDegrees(-side * plane.rudderLimitDeg, side, speed), flap(speed) + 4);
    }
  }
});

test('低速の両下げで左右均等に揚力・抵抗が増し、機首下げモーメントが生じる', () => {
  const clean = model({ ...plane, flaperon: undefined }).loadsAt(level, 0);
  const aircraft = model(plane);
  const deployed = aircraft.loadsAt(level, 0);
  assert.equal(deployed.rollMoment, 0);
  assert.ok(deployed.lift > clean.lift && deployed.drag > clean.drag);
  assert.ok(deployed.left.profileDrag > clean.left.profileDrag);
  assert.ok(deployed.pitchMoment < clean.pitchMoment);
  const turn = aircraft.loadsAt(level, 0, 1);
  assert.ok(turn.left.lift > deployed.left.lift && turn.right.lift < deployed.right.lift);
  assert.ok(turn.rollMoment > 0);
});

test('同じ対地速度でも向かい風で対気速度が8 m/sに達すれば格納する', () => {
  const retracted = model(plane, 2).loadsAt(level, 0);
  const clean = model({ ...plane, flaperon: undefined }, 2).loadsAt(level, 0);
  assert.equal(retracted.air.speed, 8);
  for (const key of ['lift', 'drag', 'pitchMoment']) assert.equal(retracted[key], clean[key]);
});
