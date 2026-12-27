import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFlight, REN_DESIGN, NAGOYA_DESIGN } from '../src/domain/flight.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { renAerodynamics } from '../src/domain/ren-aerodynamics.js';
import { renInertia } from '../src/domain/ren-inertia.js';
import { readFlightInstruments } from '../src/domain/flight-instruments.js';
import { paceWatts, sprintBudget, needsRecovery, recoverSprint, trialCriticalPower, availablePower } from '../src/domain/ren-practice.js';

const hull = [[-1, -.45], [1, -.45], [7, .4], [0, .9, 16.1], [0, .9, -16.1]];

function straight(pace) {
  const f = createFlight(REN_DESIGN, hull, { weather: 'day-easy', ringCourse: true, courseId: 'tt200' });
  f.advanceTo(10, 0, 0, paceWatts.cruise);
  f.advanceTo(20, 0, 0, pace);
  return f;
}

test('聯は同じ操舵でも直線の加速で前に出る。温存時はスタミナと引き換えに速度が落ちる', () => {
  const sprint = straight(paceWatts.sprint);
  const fast = sprint.current();
  const cruise = straight(paceWatts.cruise).current();
  const rest = straight(paceWatts.rest).current();
  assert.ok(fast.speed > cruise.speed + .7 && fast.forward > cruise.forward + 6);
  assert.ok(cruise.speed > rest.speed && cruise.forward > rest.forward);
  assert.ok(fast.reserve < cruise.reserve);
  assert.ok(cruise.reserve < sprintBudget);
  assert.equal(rest.reserve, sprintBudget);
  assert.ok(fast.bodyShift >= -.09 && fast.shift >= -.034 && fast.shift < -.02);
  assert.equal(fast.elevatorDeg, 0);
  assert.equal(fast.rudderDeg, 0);

  sprint.advanceTo(25, 0, 0, paceWatts.rest);
  const easing = sprint.current();
  assert.ok(easing.reserve > fast.reserve && Math.abs(easing.shift) < .001);
});

test('名大TTは翼幅に合わせて揚力分布・付加質量・横転慣性を変える', () => {
  const ren = aircraftProfile('ren'), nagoya = aircraftProfile('nagoya');
  const scale = nagoya.span / ren.span;
  const { panels } = renAerodynamics(nagoya.propulsion);
  assert.equal(nagoya.design, NAGOYA_DESIGN);
  assert.equal(nagoya.span, 26);
  assert.ok(nagoya.cruiseSpeed > ren.cruiseSpeed);
  assert.ok(Math.abs(panels.at(-1).end - 13) < 1e-9);
  assert.ok(Math.abs(2 * panels.reduce((sum, p) => sum + p.area, 0) - nagoya.area) < 1e-9);
  const original = renInertia(ren), short = renInertia(nagoya);
  assert.ok(Math.abs(short.added / original.added - scale) < 1e-9);
  assert.ok(Math.abs(short.roll / original.roll - scale ** 3) < 1e-9);
  assert.ok(Math.abs(nagoya.rollInertia / ren.rollInertia - scale ** 3) < 1e-9);
});

for (const [design, weather] of [[REN_DESIGN, 'night-easy'], [NAGOYA_DESIGN, 'day-hard']]) {
  const { propulsion } = aircraftProfile(design.aircraftId);
  test(propulsion.name + 'は加速で大きく消費、巡航で緩やかに消費、温存で回復', () => {
    const f = createFlight(design, hull, { weather, ringCourse: true, courseId: 'tt200' });
    f.advanceTo(6);
    const start = f.current();
    const cruiseDrain = propulsion.power - start.criticalPower;
    assert.ok(cruiseDrain >= 13 && cruiseDrain <= 17);
    assert.ok(Math.abs(start.reserve - (sprintBudget - 6 * cruiseDrain)) < 1e-7);
    f.advanceTo(16, 0, 0, paceWatts.sprint);
    const fast = f.current();
    assert.ok(Math.abs(fast.reserve - (start.reserve - 10 * (paceWatts.sprint - start.criticalPower))) < 1e-7);
    f.advanceTo(23);
    const cruise = f.current();
    assert.ok(Math.abs(cruise.reserve - (fast.reserve - 7 * cruiseDrain)) < 1e-7);
    assert.ok(Math.abs(cruise.effort - propulsion.power) < .01);
    assert.equal(readFlightInstruments(cruise, design.aircraftId).altitude, cruise.bottomHeight);
    f.advanceTo(28, 0, 0, paceWatts.rest);
    assert.ok(f.current().reserve > cruise.reserve);
  });

  test(propulsion.name + 'は加速と巡航の切り替えを連打しても同じ秒数なら同じ消費', () => {
    const f = createFlight(design, hull, { weather, ringCourse: true, courseId: 'tt200' });
    for (let i = 1; i <= 80; i++) f.advanceTo(i / 4, 0, 0, i % 2 ? paceWatts.sprint : propulsion.power);
    const sample = f.current();
    const work = 10 * (paceWatts.sprint + propulsion.power - 2 * sample.criticalPower);
    assert.ok(Math.abs(sample.reserve - (sprintBudget - work)) < 1e-7);
  });

  test(propulsion.name + 'は200秒巡航でき、温存で終盤に使える加速時間が延びる', () => {
    const critical = trialCriticalPower(propulsion.power);
    const ride = (reserve, watts, seconds) => {
      const dt = .05;
      for (let i = 0; i < seconds / dt && !needsRecovery(reserve, false); i++) {
        const load = availablePower(watts, reserve, dt, critical, true);
        reserve = recoverSprint(load, reserve, dt, critical);
      }
      return reserve;
    };
    const remaining = ride(sprintBudget, propulsion.power, 200);
    assert.ok(remaining > sprintBudget * .25 && remaining < sprintBudget * .4);
    const atTurn = ride(sprintBudget, propulsion.power, 170);
    const cruise = ride(atTurn, propulsion.power, 10);
    const save = ride(atTurn, paceWatts.rest, 10);
    assert.ok(needsRecovery(ride(cruise, paceWatts.sprint, 12), false));
    assert.ok(!needsRecovery(ride(save, paceWatts.sprint, 12), false));
  });
}

test('巡航試験の聯ではタイムトライアル用の前傾とスタミナ制限を使わない', () => {
  const f = createFlight(REN_DESIGN, hull, { weather: 'day-easy' });
  f.advanceTo(10, 0, 0, paceWatts.sprint);
  const sample = f.current();
  assert.equal(sample.shift, 0);
  assert.equal(sample.bodyShift, 0);
  assert.ok(sample.reserve > sprintBudget);
});
