import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFlight, poseAt, REN_DESIGN, NAGOYA_DESIGN } from '../src/domain/flight.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { renAerodynamics } from '../src/domain/ren-aerodynamics.js';
import { renInertia } from '../src/domain/ren-inertia.js';
import { readFlightInstruments } from '../src/domain/flight-instruments.js';
import { trialPace, sprintBudget, needsRecovery, recoverSprint, sprintSeconds, availablePower } from '../src/domain/ren-practice.js';
import { trialEvents } from '../src/application/trial-events.js';
import { trialNavigation } from '../src/domain/time-trial.js';
const ren = trialPace('ren'), nagoya = trialPace('nagoya');

const hull = [[-1, -.45], [1, -.45], [7, .4], [0, .9, 16.1], [0, .9, -16.1]];

function straight(pace) {
  const f = createFlight(REN_DESIGN, hull, { weather: 'day-easy', ringCourse: true, courseId: 'tt200' });
  f.advanceTo(10, 0, 0, ren.cruise);
  f.advanceTo(20, 0, 0, pace);
  return f;
}

test('聯は同じ操舵でも直線の加速で前に出る。温存時はスタミナと引き換えに速度が落ちる', () => {
  const sprint = straight(ren.sprint);
  const fast = sprint.current();
  const cruise = straight(ren.cruise).current();
  const rest = straight(ren.rest).current();
  assert.ok(fast.speed > cruise.speed + .7 && fast.forward > cruise.forward + 6);
  assert.ok(cruise.speed > rest.speed && cruise.forward > rest.forward);
  assert.ok(fast.reserve < cruise.reserve);
  assert.ok(cruise.reserve < sprintBudget);
  assert.equal(rest.reserve, sprintBudget);
  assert.ok(fast.bodyShift >= -.09 && fast.shift >= -.034 && fast.shift < -.02);
  assert.equal(fast.elevatorDeg, 0);
  assert.equal(fast.rudderDeg, 0);

  sprint.advanceTo(25, 0, 0, ren.rest);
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
  const pace = trialPace(design.aircraftId);
  test(propulsion.name + 'は強制回復中にプロペラとペダルが止まり、リプレイも同じ角度で止まる', () => {
    const f = createFlight(design, hull, { weather:'day-hard', ringCourse:true, courseId:'tt' });
    f.advanceTo(46,0,0,pace.sprint);
    const run=f.trialRun();
    const first=f.samples.findIndex(s=>s.recovering);
    assert.ok(first>0);
    const end=f.samples.findIndex((s,i)=>i>first && !s.recovering);
    assert.ok(end>first+100);
    const stopped=f.samples[first+20];
    for(const s of f.samples.slice(first+20,end)) {
      assert.equal(s.rpm,0);
      assert.equal(s.cadence,0);
      assert.equal(s.propellerAngle,stopped.propellerAngle);
      assert.equal(s.crankAngle,stopped.crankAngle);
    }
    const replay=poseAt(run,stopped.t+.027);
    assert.equal(replay.propellerAngle,stopped.propellerAngle);
    assert.equal(replay.rpm,0);
    assert.ok(f.samples.slice(end).some(s=>!s.recovering && s.rpm>60));
  });
  test(propulsion.name + 'は加速で大きく消費、巡航で緩やかに消費、温存で回復', () => {
    const f = createFlight(design, hull, { weather, ringCourse: true, courseId: 'tt200' });
    f.advanceTo(6);
    const start = f.current();
    const cruiseDrain = propulsion.power - start.criticalPower;
    assert.equal(start.criticalPower, pace.critical);
    assert.equal(propulsion.power, pace.cruise);
    assert.ok(cruiseDrain > 0 && cruiseDrain <= 20);
    assert.ok(Math.abs(start.reserve - (sprintBudget - 6 * cruiseDrain)) < 1e-7);
    f.advanceTo(16, 0, 0, pace.sprint);
    const fast = f.current();
    assert.ok(Math.abs(fast.reserve - (start.reserve - 10 * (pace.sprint - start.criticalPower))) < 1e-7);
    f.advanceTo(23);
    const cruise = f.current();
    assert.ok(Math.abs(cruise.reserve - (fast.reserve - 7 * cruiseDrain)) < 1e-7);
    assert.ok(Math.abs(cruise.effort - propulsion.power) < .01);
    assert.equal(readFlightInstruments(cruise, design.aircraftId).altitude, cruise.bottomHeight);
    f.advanceTo(28, 0, 0, pace.rest);
    assert.ok(f.current().reserve > cruise.reserve);
  });

  test(propulsion.name + 'は加速と巡航の切り替えを連打しても同じ秒数なら同じ消費', () => {
    const f = createFlight(design, hull, { weather, ringCourse: true, courseId: 'tt200' });
    for (let i = 1; i <= 80; i++) f.advanceTo(i / 4, 0, 0, i % 2 ? pace.sprint : propulsion.power);
    const sample = f.current();
    const work = 10 * (pace.sprint + propulsion.power - 2 * sample.criticalPower);
    assert.ok(Math.abs(sample.reserve - (sprintBudget - work)) < 1e-7);
  });

  test(propulsion.name + 'は200秒巡航でき、温存で終盤に使える加速時間が延びる', () => {
    const { critical } = pace;
    const ride = (reserve, watts, seconds) => {
      const dt = .05;
      for (let i = 0; i < seconds / dt && !needsRecovery(reserve, false); i++) {
        const load = availablePower(watts, reserve, dt, critical, true);
        reserve = recoverSprint(load, reserve, dt, pace);
      }
      return reserve;
    };
    const remaining = ride(sprintBudget, propulsion.power, 200);
    assert.ok(remaining >= sprintBudget * .18 && remaining < sprintBudget * .60);
    const atTurn = ride(sprintBudget, propulsion.power, 170);
    const cruise = ride(atTurn, propulsion.power, 10);
    const save = ride(atTurn, pace.rest, 10);
    const finish = Math.ceil(sprintSeconds(cruise,pace)+1);
    assert.ok(needsRecovery(ride(cruise, pace.sprint, finish), false));
    assert.ok(!needsRecovery(ride(save, pace.sprint, finish), false));
  });
}

test('巡航試験の聯ではタイムトライアル用の前傾とスタミナ制限を使わない', () => {
  const f = createFlight(REN_DESIGN, hull, { weather: 'day-easy' });
  f.advanceTo(10, 0, 0, ren.sprint);
  const sample = f.current();
  assert.equal(sample.shift, 0);
  assert.equal(sample.bodyShift, 0);
  assert.ok(sample.reserve > sprintBudget);
});

test('終盤の出力制限を含む加速可能時間は、両機とも120 Hzでの強制休脚までの時間と一致する', () => {
  const dt = 1 / 120;
  for (const pace of [ren, nagoya]) for (const start of [1, .4, .04, .01, 0]) {
    let reserve = start * sprintBudget;
    const predicted = sprintSeconds(reserve, pace);
    let seconds = 0;
    while (!needsRecovery(reserve, false) && seconds < 60) {
      const watts = availablePower(pace.sprint, reserve, dt, pace.critical, true);
      reserve = recoverSprint(watts, reserve, dt, pace);
      seconds += dt;
    }
    assert.ok(Math.abs(predicted - seconds) <= dt);
  }
});

test('名大TTは瞬発力、聯は持続時間と休脚後の立て直しに強い', () => {
  assert.ok(nagoya.sprint - nagoya.cruise > ren.sprint - ren.cruise);
  assert.ok(sprintSeconds(sprintBudget, ren) > sprintSeconds(sprintBudget, nagoya) + 8);
  const save = pace => recoverSprint(pace.rest, 0, 10, pace);
  assert.ok(save(ren) > save(nagoya));
  const coast = pace => needsRecovery(recoverSprint(0, .01 * sprintBudget, 8, pace, true), true);
  assert.equal(coast(ren), false);
  assert.equal(coast(nagoya), true);
});

test('ボートマンは青旗まで加速を続けられる機体、風、進路、高度が揃った時だけ合図する', () => {
  function cue(id, headwind = 0, overrides = {}) {
    const next = trialEvents(id);
    const s = {
      courseId: 'tt200', courseLeg: 2, splits: [{}, { score: 40 }], t: 60,
      forward: 65 + 110, right: 0, track: Math.PI, heading: Math.PI, bank: 0, turnSide: -1,
      headwind, groundSpeed: 8 - headwind, bottomHeight: 6,
      reserve: sprintBudget / 2, effort: trialPace(id).cruise, ...overrides,
    };
    const read = () => next(s, trialNavigation(s), () => null)?.cue;
    assert.equal(read(), 'return');
    s.t += 3;
    const result = read();
    s.t += .1;
    assert.notEqual(read(), 'attack');
    return result;
  }
  assert.equal(cue('ren'), 'attack');
  assert.notEqual(cue('ren', 2), 'attack');
  assert.notEqual(cue('nagoya'), 'attack');
  assert.equal(cue('nagoya', -4), 'attack');
  assert.notEqual(cue('ren', 0, { right: 145 }), 'attack');
  assert.notEqual(cue('ren', 0, { bottomHeight: 1 }), 'attack');
  assert.notEqual(cue('ren', 0, { recovering: true }), 'attack');
  assert.notEqual(cue('ren', 0, { bank: .055, rudderDeg: -10, rollRate: -.03 }), 'attack');
  assert.notEqual(cue('ren', 0, { bank: .01, rollRate: -.025 }), 'attack');
  assert.notEqual(cue('nagoya', -4, { rudderDeg: 8 }), 'attack');
  assert.notEqual(cue('ren', 0, { bank: .0347, rollRate: .007 }), 'attack');
  assert.equal(cue('ren', 0, { forward: 165 }), 'attack');
});

test('旋回中も操舵の合図を優先し、加速があとわずかなら一度だけ温存を促す', () => {
  const s = {
    courseId: 'tt200', courseLeg: 1, forward: 280, right: -40, turnSide: -1,
    track: Math.PI / 4, bank: 7 * Math.PI / 180, groundSpeed: 8, bottomHeight: 6,
    reserve: .1 * sprintBudget, effort: nagoya.sprint,
  };
  const next = trialEvents('nagoya');
  const read = t => next({ ...s, t }, trialNavigation(s), () => null)?.cue;
  assert.equal(read(20), 'start');
  assert.equal(read(21), 'turn');
  assert.equal(read(21.1), undefined);
  assert.equal(read(23), 'low');
  assert.equal(read(23.1), undefined);
});
