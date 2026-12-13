import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { readFlightInstruments } from '../src/domain/flight-instruments.js';
import { createFlight, poseAt, REN_DESIGN, waterRunoutPose, WATER_RUNOUT_SECONDS } from '../src/domain/flight.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { propellerModel, wingPolar } from '../src/domain/powered-cruise.js';
import { GRAVITY, RAD_PER_RPM } from '../src/domain/units.js';

const hull = [[-1, -.45], [1, -.45], [7, .4], [0, .9, 16.1], [0, .9, -16.1]];
const plane = aircraftProfile('ren').propulsion;
const create = (weather = 'calm') => createFlight(REN_DESIGN, hull, { weather });
const near = (actual, expected, tolerance) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' vs ' + expected);

test('聯の巡航設計点でプロペラ軸、揚力、抵抗が釣り合い、離台後も120秒を超えて飛ぶ', () => {
  const { lift, drag } = wingPolar(plane)(7.2, 0);
  const { thrust, acceleration } = propellerModel(plane)(144 * RAD_PER_RPM, 7.2, 203);
  near(lift, 87.7 * GRAVITY, 1e-5);
  near(thrust, 22, 1e-5);
  near(drag, thrust, 1e-5);
  near(acceleration, 0, 1e-8);
  const flight = create();
  flight.advanceTo(60);
  const first = flight.current();
  flight.advanceTo(240);
  const last = flight.current();
  assert.equal(flight.time, 240);
  assert.equal(flight.result, null);
  // At finite height 203 W exceeds the new level-flight requirement.
  assert.ok(last.height > first.height);
  // At finite height, excess thrust pitches the nose slightly down.
  // The pilot's moving legs exchange energy twice per revolution. Average
  // six revolutions for trim and integrate the actual time series for travel.
  const cruise = flight.samples.filter(s => s.t >= first.t && s.t <= last.t);
  const tail = cruise.filter(s => s.t > last.t - 5);
  near(tail.reduce((total, s) => total + s.speed, 0) / tail.length, 7.2173, .001);
  const rpm = tail.map(s => s.rpm);
  assert.ok(Math.min(...rpm) < 143 && Math.max(...rpm) > 146);
  const integral = key => cruise.slice(1).reduce((sum, b, i) =>
    sum + .5 * (b.t - cruise[i].t) * (cruise[i][key] + b[key]), 0);
  near(last.propellerAngle - first.propellerAngle, integral('rpm') * RAD_PER_RPM, .01);
  near(last.pathLength - first.pathLength, integral('groundSpeed'), .01);
  assert.equal(readFlightInstruments(last, 'ren').altitude, last.bottomHeight);
});

test('聯は舵で昇降と左右旋回ができ、風が対地速度と航跡を変える', () => {
  const control = (pitch, rudder, weather = 'calm', seconds = 5, instantRudder = false) => {
    const f = createFlight(REN_DESIGN, hull, { weather, instantRudder });
    f.advanceTo(30);
    f.advanceTo(30 + seconds, pitch, rudder);
    return f.current();
  };
  const climb = pitch => control(pitch, 0, 'calm', 2.5);
  const neutral = climb(0), straight = control(0, 0);
  for (const sign of [-1, 1]) {
    const pitched = climb(sign), turned = control(0, sign);
    assert.equal(pitched.elevatorDeg, sign * 10);
    assert.equal(pitched.shift, 0);
    assert.ok(sign * (pitched.height - neutral.height) > .5);
    assert.ok(sign * (pitched.speed - neutral.speed) < -.5);
    assert.equal(turned.rudderDeg, sign * 12.5);
    assert.ok(sign * turned.bank > .05);
    // Same full input for five seconds, with and without fin buildup.
    const instant = control(0, sign, 'calm', 5, true);
    assert.ok(sign * (instant.right - straight.right) > 2);
    near(sign * (turned.right - straight.right), 1.83, .02);
    assert.ok(sign * (instant.heading - turned.heading) > 0);
    assert.ok(sign * turned.heading > .2);
  }
  // Continuing to pull past the initial climb costs airspeed and lift.
  const stalled = control(1, 0);
  assert.ok(stalled.verticalSpeed < 0 && stalled.height < neutral.height);
  // Resolve wind along the actual heading, including the uncommanded turn.
  for (const [weather, wind] of [['tail', 1.2], ['head', -1.2]]) {
    const s = control(0, 0, weather);
    near(s.headwind, -wind * Math.cos(s.heading), 1e-9);
    const along = s.groundSpeed * Math.cos(s.track) - wind;
    near(Math.hypot(along, s.groundSpeed * Math.sin(s.track), s.verticalSpeed), s.speed, 1e-8);
  }
  const drift = create('cross');
  drift.advanceTo(5);
  const cross = drift.current();
  // Early drift downwind, while the free fin turns the nose into wind.
  assert.ok(cross.right > 1 && cross.track > 0 && cross.heading < 0);
  assert.ok(cross.track - cross.heading > .1);
});

test('聯はペダル出力の変更と漕ぎ止めを記録し、回転の惰性を着水後まで再生する', () => {
  const f = create();
  const cut = 31 + 2 / 120;
  f.advanceTo(30);
  f.advanceTo(cut, 0, .5, 300);
  const boosted = f.current();
  assert.ok(boosted.rpm > 144 && boosted.verticalSpeed > 0);
  f.advanceTo(cut + 1 / 120, 0, 0, 0);
  assert.ok(f.current().rpm < boosted.rpm && f.current().rpm > 144);
  f.advanceTo(38, 0, 0, 0);
  const coast = f.current();
  assert.ok(coast.verticalSpeed < 0 && coast.rpm > 0 && coast.rpm < plane.rpm);
  assert.ok(propellerModel(plane)(coast.rpm * RAD_PER_RPM, coast.speed, 0).thrust < 0);
  f.advanceTo(200, 0, 0, 0);
  const run = f.result;
  assert.ok(run.duration > 38 && run.duration < 200);
  assert.equal(run.samples.at(-1).bottomHeight, 0);
  assert.equal(run.distance, run.samples.at(-1).pathLength);
  assert.ok(run.distance > Math.hypot(run.tailForward, run.tailRight));
  assert.equal(poseAt(run, cut - .001).watts, 300);
  assert.equal(poseAt(run, cut + .001).watts, 0);
  const replay = poseAt(run, cut);
  near(replay.propellerAngle, boosted.propellerAngle, .01);
  near(replay.rpm, boosted.rpm, 4);
  assert.deepEqual(poseAt(run, cut), replay);
  const contact = poseAt(run, run.duration);
  const settled = waterRunoutPose(contact, WATER_RUNOUT_SECONDS, hull, 'calm');
  assert.ok(settled.propellerAngle > contact.propellerAngle);
  assert.equal(settled.rpm, 0);
  assert.equal(settled.watts, 0);
});

test('聯の低回転プロペラは前進気流で回され、機体に抵抗を返す', () => {
  const rotor = propellerModel(plane);
  const stopped = rotor(0, plane.speed, 0);
  assert.ok(stopped.thrust < 0);
  assert.ok(stopped.acceleration > 0);
  const still = rotor(0, 0, 0);
  near(still.thrust, 0, 1e-9);
  near(still.acceleration, 0, 1e-9);
});

test('聯の巡航から10秒間、旋回で高度を使い、漕ぎ増すとその損失を補える', () => {
  // The frame's instantaneous speed oscillates twice per crank revolution.
  const meanLap = (f, key) => {
    const start = f.current().crankAngle - 2 * Math.PI;
    const lap = f.samples.filter(s => s.crankAngle > start);
    return lap.reduce((sum, s) => sum + s[key], 0) / lap.length;
  };
  const turnHeights = [];
  for (const watts of [0, 203, 300]) {
    const straight = create(), turn = create();
    straight.advanceTo(90);
    turn.advanceTo(90);
    const initial = straight.current(), trim = meanLap(straight, 'speed');
    straight.advanceTo(100, 0, 0, watts);
    turn.advanceTo(100, 0, 1, watts);
    const a = straight.current(), b = turn.current();
    assert.equal(b.t, 100);
    assert.ok(b.height < a.height && b.track > a.track && b.bank > 0);
    // With a free pitch attitude, power changes climb rate. The speed
    // can oscillate about trim during the longitudinal transient.
    if (watts === 0) assert.ok(a.height < initial.height && a.verticalSpeed < 0);
    else assert.ok(a.height > initial.height && meanLap(straight, 'verticalSpeed') > 0);
    if (watts === 203) near(meanLap(straight, 'speed'), trim, .001);
    turnHeights.push(b.height);
  }
  assert.ok(turnHeights[0] < turnHeights[1] && turnHeights[1] < turnHeights[2]);
});

test('聯はピッチ・バンク・方位を反映した左右の位置で風と対水面高度を読む', () => {
  const profile = aircraftProfile('ren');
  const launch = { edgeRight: 7, edgeForward: 13 };
  const calls = [];
  const level = { right: 0, forward: 0, height: 8, pathLength: 0, pitch: 0, bank: 0,
    u: plane.speed, v: 0, w: 0, heading: 0, p: 0, q: 0, r: 0 };
  const model = poweredFlightDynamics(profile, launch, 'calm', 17, (_weather, pos) => {
    calls.push(pos);
    return { headwind: 0, updraft: 0 };
  });
  const flat = model.loadsAt(level, 0);
  near(flat.lift, plane.mass * GRAVITY, .001);
  near(flat.rollMoment, 0, 1e-8);
  near(flat.left.height, flat.right.height, 1e-9);
  assert.ok(calls[1].right < launch.edgeRight && calls[2].right > launch.edgeRight);
  calls.length = 0;
  const banked = model.loadsAt({ ...level, pitch: .1, bank: .15, heading: Math.PI / 2 }, 0);
  near(calls[1].height, banked.left.height, 1e-9);
  near(calls[2].height, banked.right.height, 1e-9);
  assert.ok(calls.every(p => p.gustOffset === 17));
  assert.ok(calls[1].forward > calls[2].forward);
  assert.ok(banked.left.height > banked.right.height);
  const free = model.loadsAt({ ...level, pitch: .1, bank: .15, heading: Math.PI / 2, height: 1e8 }, 0);
  // Isolate ground effect at identical incidence and airspeed on each side.
  for (const side of ['left', 'right']) {
    near(banked[side].profileDrag, free[side].profileDrag, 1e-10);
    assert.ok(banked[side].inducedDrag < free[side].inducedDrag);
  }
  assert.ok(banked.left.inducedDrag / free.left.inducedDrag > banked.right.inducedDrag / free.right.inducedDrag);
  const high = model.loadsAt({ ...level, height: 1e8 }, 0);
  near(high.drag, plane.thrust, 1e-6);
  assert.ok(flat.drag < high.drag);
});

test('聯は上昇風を受けた翼が上がり、上昇中の翼の追加荷重は小さくなる', () => {
  const state = { right: 0, forward: 0, height: 8, pathLength: 0, pitch: 0, bank: 0,
    u: plane.speed, v: 0, w: 0, heading: 0, p: 0, q: 0, r: 0 };
  function loads(side, rate = 0) {
    const field = (_mode, pos) => ({ headwind: 0, updraft: side === 0 || side * pos.right > 2 ? .5 : 0 });
    const model = poweredFlightDynamics(aircraftProfile('ren'), { edgeRight: 0, edgeForward: 0 }, 'calm', 0, field);
    return model.loadsAt({ ...state, p: rate }, 0);
  }
  const left = loads(-1), right = loads(1);
  assert.ok(left.left.lift > left.right.lift && left.rollMoment > 0);
  near(left.rollMoment, -right.rollMoment, 1e-9);
  near(loads(0).rollMoment, 0, 1e-9);
  assert.ok(loads(-1, .02).rollMoment < left.rollMoment);
});

test('聯は尾翼だけに入る風と機体角速度から復元モーメントを生じる', () => {
  const profile = aircraftProfile('ren');
  const state = { right: 0, forward: 0, height: 10, pathLength: 0, pitch: 0, bank: 0,
    heading: 0, u: plane.speed, v: 0, w: 0, p: 0, q: 0, r: 0, omega: 0, elevatorDeg: 0 };
  function rates(field, changes = {}, turn = 0) {
    const model = poweredFlightDynamics(profile, { edgeRight: 0, edgeForward: 0 }, 'calm', 0, field);
    return model.rates({ ...state, ...changes }, 0, 0, turn);
  }
  const still = () => ({ headwind: 0, updraft: 0 });
  const horizontalGust = (_mode, pos) => ({ headwind: 0, updraft: Math.abs(pos.forward + 5.30) < .1 ? .5 : 0 });
  const finGust = (_mode, pos) => ({ headwind: 0, updraft: 0, crosswind: Math.abs(pos.forward + 6.10) < .1 ? .5 : 0 });
  assert.ok(rates(horizontalGust).q < 0); // tail rises, nose falls
  near(rates(horizontalGust).r, 0, 1e-12);
  assert.ok(rates(finGust).r > 0); // wind from the right pushes fin to port
  assert.ok(rates(still, { q: .05 }).q < 0 && rates(still, { r: .05 }).r < 0);
  for (const sign of [-1, 1]) {
    const turn = rates(still, {}, sign), pitch = rates(still, { elevatorDeg: sign * 2 });
    assert.ok(sign * turn.r > 0 && sign * turn.v < 0);
    assert.ok(sign * pitch.q > 0 && sign * pitch.w < 0);
    near(rates(still, { u: plane.speed / 2 }, sign).r, turn.r / 4, 1e-10);
    assert.ok(sign * rates(still, { omega: plane.rpm * RAD_PER_RPM }, sign).r > sign * turn.r);
  }
  // At zero airspeed and RPM the controls have no authority. An unsupported
  // drop can still pitch from the offset between added mass and the CG.
  const drop = rates(still, { u: 0 });
  const deflected = rates(still, { u: 0, elevatorDeg: 10 }, 1);
  near(deflected.q, drop.q, 1e-12);
  near(deflected.r, 0, 1e-12);
  const ground = poweredFlightDynamics(profile, { edgeRight: 0, edgeForward: 0 }, 'calm', 0, still, { ground: true });
  near(ground.rates({ ...state, u: 0, elevatorDeg: 10 }, 0, 0, 1).q, 0, 1e-12);
});

test('聯は自由空間の設計巡航で全力・全モーメントが釣り合う', () => {
  const model = poweredFlightDynamics(aircraftProfile('ren'), { edgeRight: 0, edgeForward: 0 }, 'calm', 0);
  const state = { right: 0, forward: 0, height: 1e8, pathLength: 0, pitch: 0, bank: 0,
    heading: 0, u: 7.2, v: 0, w: 0, p: 0, q: 0, r: 0, omega: 144 * RAD_PER_RPM, elevatorDeg: 0 };
  const rates = model.rates(state, 0, 0, 0, undefined, 203);
  for (const axis of ['u', 'v', 'w', 'p', 'q', 'r', 'omega']) near(rates[axis], 0, 1e-7);
});

test('聯の短い当て舵、切り返し、中立復帰は記録のコマ間でも実時間と一致する', () => {
  const flight = create(), poses = [];
  flight.advanceTo(30);
  const step = (frames, input, expected) => {
    flight.advanceTo(30 + frames / 120, input, input);
    const sample = flight.current();
    near(sample.rudderDeg, expected, 1e-9);
    poses.push(sample);
  };
  step(2, 1, 1.25);
  step(3, 0, 0);
  step(23, 1, 12.5);
  step(27, -1, 7.5);
  step(34, -1, -.625);
  step(35, 0, 0);
  flight.advanceTo(200, 0, 0, 0);
  for (const sample of poses.reverse()) {
    const replay = poseAt(flight.result, sample.t);
    near(replay.rudderDeg, sample.rudderDeg, 1e-9);
    near(replay.elevatorDeg, sample.elevatorDeg, 1e-9);
  }
});

test('1ステップの内側で中立まで戻る当て舵も空力に効き、リプレイで舵角を復元できる', () => {
  const flight = create(), neutral = create();
  flight.advanceTo(.001);
  flight.advanceTo(.003, 1, -1);
  flight.advanceTo(1 / 120);
  neutral.advanceTo(1 / 120);
  const pose = flight.current();
  assert.equal(pose.rudderDeg, 0);
  assert.equal(pose.elevatorDeg, 0);
  assert.ok(pose.yawRate < neutral.current().yawRate);
  assert.ok(pose.pitchRate > neutral.current().pitchRate);
  flight.advanceTo(200, 0, 0, 0);
  const run = flight.result;
  assert.deepEqual(run.turnInputs, [{ start: .001, end: .003, direction: -1 }]);
  near(poseAt(run, .003).rudderDeg, -.15, 1e-10);
  near(poseAt(run, .003).elevatorDeg, .036, 1e-10);
  near(poseAt(run, .0035).rudderDeg, -.075, 1e-10);
  near(poseAt(run, .005).rudderDeg, 0, 1e-10);
});

test('聯の複数の切り返しは表示頻度によらず一致し、接水後の入力を記録しない', () => {
  function run(hz) {
    const f = create();
    let frame = 1;
    for (const [until, pitch, turn] of [[1.003, 0, 0], [1.005, 1, -1], [1.007, -.5, .5],
      [1.236, .1, -.7], [1.42, 0, 0], [3, -.12, .12]]) {
      while (frame / hz < until) f.advanceTo(frame++ / hz, pitch, turn);
      f.advanceTo(until, pitch, turn);
    }
    f.advanceTo(200, -.25, .2, 0);
    return f.result;
  }
  const sparse = run(15);
  assert.equal(sparse.turnInputs.at(-1).end, sparse.duration);
  assert.equal(sparse.inputs.at(-1).end, sparse.duration);
  for (const hz of [30, 60, 144]) {
    const dense = run(hz);
    assert.deepEqual(dense.turnInputs, sparse.turnInputs);
    assert.deepEqual(dense.inputs, sparse.inputs);
    assert.deepEqual(dense.samples, sparse.samples);
  }
});
