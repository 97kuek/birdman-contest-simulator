import assert from 'node:assert/strict';
import test from 'node:test';
import { FlightSession } from '../src/application/flight-session.js';
import { createRunwayTrial } from '../src/application/runway-trial.js';
import { createFlight, poseAt, REN_DESIGN, waterRunoutPose } from '../src/domain/flight.js';
import { advanceDrive, brakeTorque, coastPedals, driveSnapshot, replayDrive, rotorAcceleration, inputInertia, lockedInertia, propInertia, propTurnsPerCrank } from '../src/domain/ren-drive.js';
import { CRUISE_AIRCRAFT, propellerModel } from '../src/domain/powered-cruise.js';
import { crankCycle } from '../analysis/ren-crank-inertia.js';
import { legModel, legMomentum } from '../src/domain/ren-legs.js';
import { GRAVITY, RAD_PER_RPM } from '../src/domain/units.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b);
const hull = [[-1,-.45],[1,-.45],[7,.4],[0,.9,-16.1],[0,.9,16.1]];
function energy(s, frame = s) {
  const leg = legModel(s.crankAngle ?? 0, propTurnsPerCrank, frame.pitch, frame.bank)(0);
  return .5 * (propInertia * s.omega ** 2 + leg.inertia * s.inputOmega ** 2) + leg.potential;
}
const plane = CRUISE_AIRCRAFT.ren, trim = plane.rpm * RAD_PER_RPM;

test('推力仕事と誘導損失、伝達損失、風車回収分を回転軸で検算する', () => {
  for (const density of [1.08, 1.225, 1.3]) {
    const rotor = propellerModel(plane, density);
    for (const omega of [0, 1, 8, trim, 19]) for (const axial of [-1, 0, 3, 7.2, 10, 15]) {
      const budget = {};
      const { thrust, shaftTorque } = rotor(omega, axial, 0, 0, budget);
      assert.ok(budget.loss >= 0 && budget.induced >= 0);
      near(budget.propulsion, thrust * axial);
      near(-shaftTorque * omega, budget.propulsion + budget.induced + budget.loss);
    }
  }
  const budget = {};
  const load = propellerModel(plane)(trim, 7.2, 203, trim, budget);
  near(budget.propulsion, 158.4);
  near(budget.shaft, -203);
  near(load.acceleration, 0);
});

test('再接続の前後でエネルギーを生まず、フリーはプロペラからペダルを逆駆動しない', () => {
  near(inputInertia + propInertia, lockedInertia);
  let crossed = 0;
  for (const hz of [60, 120, 240]) for (const omega of [0, 4, 8, trim, 20])
    for (const ratio of [0, .4, .9, 1]) for (const watts of [10, 120, 203, 300, 406]) {
      const initial = { omega, inputOmega: omega * ratio };
      const torque = propellerModel(plane)(omega, 7.2, watts).shaftTorque;
      const s = advanceDrive(initial, torque, watts, 1 / hz);
      near(energy(s) - energy(initial), s.workRate / hz + torque * s.propellerAngle);
      assert.ok(s.workRate >= 0 && s.workRate <= watts + 1e-8);
      assert.ok(s.omega >= s.inputOmega && s.inputOmega >= 0);
      assert.ok(s.propellerAngle + 1e-10 >= 2 * s.crankAngle);
      if (initial.inputOmega < omega && s.omega === s.inputOmega) crossed++;
    }
  assert.ok(crossed > 0);
  const free = advanceDrive({ omega: 0, inputOmega: 0 }, 3, 0, .01);
  assert.ok(free.omega > 0);
  assert.equal(free.crankAngle, 0);
});

test('予回転の立ち上がりは湖と滑走路で同じトルク制限を受け、低回転から300 Wを消費しない', () => {
  const lake = new FlightSession(hull, 'calm', undefined, undefined, 'ren');
  const field = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
  for (const t of [0, .05, .1, .15, .2, 1, 4.1]) {
    const a = lake.onDeckAt(t), b = field.onGroundAt(t);
    for (const key of ['rpm', 'cadence', 'reserve', 'watts']) near(a[key], b[key], .05);
    near(a.rpm, a.cadence * 2);
    if (t <= .1) assert.equal(a.reserve, 15000);
    if (t === .05) assert.ok(a.watts > 0 && a.watts < 100);
    if (t === .2) near(a.watts, 300, .001);
  }
});

test('短い漕ぎ直しで足が追いつくまで回転軸には力が入らず、再生時も位相と実出力が一致する', () => {
  const f = createFlight(REN_DESIGN, hull, { weather: 'calm' });
  f.advanceTo(30);
  f.advanceTo(31, 0, 0, 0);
  const points = [f.current()];
  for (let i = 1; i <= 12; i++) {
    f.advanceTo(31 + i / 120, 0, 0, 300);
    points.push(f.current());
  }
  assert.equal(points[0].cadence, 0);
  assert.ok(points[1].rpm < points[0].rpm && points[1].cadence > 0 && points[1].cadence * 2 < points[1].rpm);
  near(points.at(-1).cadence * 2, points.at(-1).rpm);
  f.advanceTo(31.2, 0, 0, 300);
  f.advanceTo(200, 0, 0, 0);
  // Check intermediate frames too, including the fraction of a step
  // where the freewheel catches or the rider comes to a full stop.
  const delta = 1e-6;
  for (let i = 0; i < 240; i++) for (let j = 1; j < 10; j++) {
    const t = 30 + (i + j / 10) / 120;
    const before = poseAt(f.result, t - delta), pose = poseAt(f.result, t), after = poseAt(f.result, t + delta);
    const rpm = key => (after[key] - before[key]) / (2 * delta * RAD_PER_RPM);
    near(rpm('crankAngle'), pose.cadence, .001);
    near(rpm('propellerAngle'), pose.rpm, .001);
    assert.ok(pose.cadence >= 0 && pose.cadence * propTurnsPerCrank <= pose.rpm + 1e-6);
    if (t > 30.5 && t < 31) {
      near(pose.crankAngle, points[0].crankAngle);
      assert.ok(pose.rpm > 0);
    }
  }
  for (const sample of points.reverse()) {
    const replay = poseAt(f.result, sample.t);
    for (const key of ['watts', 'cadence', 'rpm', 'crankAngle', 'propellerAngle', 'reserve'])
      near(replay[key], sample[key], 1e-7);
  }
  assert.ok(Object.keys(f.result.driveTransitions).length < 30);
});

test('着水後に足の動きだけが先に止まり、プロペラは回り続ける', () => {
  const f = createFlight(REN_DESIGN, hull, { weather: 'calm' });
  f.advanceTo(12, -1, 0, 203);
  const end = f.result.samples.at(-1);
  const a = waterRunoutPose(end, .025, hull, 'calm'), b = waterRunoutPose(end, .5, hull, 'calm');
  assert.ok(a.crankAngle > end.crankAngle && a.cadence < end.cadence);
  assert.ok(b.cadence === 0 && b.rpm > 0 && b.propellerAngle > a.propellerAngle);
});

test('低回転の停止と再接続を再生しても逆転せず、クランクが軸を追い越さない', () => {
  const dt = 1 / 120;
  for (const omega of [.001, .1, 5, 15]) for (const ratio of [0, .6, .999, 1])
    for (const watts of [0, 80, 203, 300]) for (const load of [-20, -5, 0, 2]) {
      const initial = { omega, inputOmega: omega * ratio, crankAngle: 100, propellerAngle: 210, activation: 1 };
      const a = { t: 0, ...driveSnapshot(initial) };
      const b = { t: dt, ...driveSnapshot(advanceDrive(initial, load, watts, dt)) };
      let previous = a;
      for (let i = 0; i <= 20; i++) {
        const pose = {};
        replayDrive(pose, a, b, dt * i / 20);
        assert.ok(pose.cadence >= 0 && pose.rpm >= propTurnsPerCrank * pose.cadence - 1e-8);
        assert.ok(pose.crankAngle >= previous.crankAngle - 1e-10);
        assert.ok(pose.propellerAngle >= previous.propellerAngle - 1e-10);
        previous = pose;
      }
      for (const key of ['cadence', 'rpm', 'crankAngle', 'propellerAngle']) near(previous[key], b[key]);
    }
});

test('脚の慣性と重力仕事をBlender実形状の全周と照合し、運動方程式と仕事積分の初期応答を比べる', () => {
  const cycle = crankCycle();
  for (const [pitch, bank] of [[0, 0], [.35, -.2], [-.35, .2]]) {
    for (const { angle, inertia, up, aft } of cycle) {
      const leg = legModel(angle, propTurnsPerCrank, pitch, bank)(0);
      near(leg.inertia * propTurnsPerCrank ** 2, inertia, .000016);
      near(leg.potential, up * Math.cos(pitch) * Math.cos(bank) - aft * Math.sin(pitch), .000023);
      const s = { omega: trim, inputOmega: trim, crankAngle: angle, pitch, bank };
      const torque = -plane.power / trim, dt = 1e-6;
      const expected = rotorAcceleration(trim, trim, torque, plane.power, s);
      near((advanceDrive(s, torque, plane.power, dt).omega - trim) / dt, expected, .00006);
    }
  }
});

test('同じ回転数でも踏み位置で制動距離が変わり、着水時の脚も同じ角度で停止する', () => {
  const stop = angle => {
    let s = { omega: trim, inputOmega: trim, crankAngle: angle, propellerAngle: 0 };
    const initial = driveSnapshot(s);
    for (let i = 0; i < 24; i++) s = advanceDrive(s, -plane.power / trim, 0, 1 / 120);
    near(s.inputOmega, 0);
    near(coastPedals(initial, .2).crankAngle, s.crankAngle);
    return (s.crankAngle - angle) * 180 / Math.PI;
  };
  near(stop(Math.PI / 4), 20.793, .001);
  near(stop(3 * Math.PI / 4), 6.254, .001);
  near(stop(0), stop(Math.PI));
});

test('傾いた機体での再接続と制動も脚の位置エネルギーを含めて仕事と釣り合う', () => {
  for (const speed of [.01, 1, 5, trim]) for (const ratio of [.25, .98, 1])
    for (const target of [0, 5, 203, 300]) for (const load of [-50, -12, 3]) {
      const s = { omega: speed, inputOmega: speed * ratio, pitch: .3, bank: -.2, crankAngle: 1.25 };
      const dt = 1 / 60, next = advanceDrive(s, load, target, dt);
      const pedals = (next.crankAngle - s.crankAngle) * propTurnsPerCrank;
      const work = target ? next.workRate * dt : -brakeTorque * pedals;
      near(energy(next, s) - energy(s), work + load * next.propellerAngle);
      assert.ok(next.propellerAngle >= pedals - 1e-10 && next.inputOmega <= next.omega);
    }
});

test('聯の機体座標系で脚とクランクの一次モーメント・角運動量をBlenderの全周と照合する', () => {
  const delta = 1e-5;
  for (const s of crankCycle()) {
    const m = legMomentum(s.angle, 1);
    near(m.x, -s.aft / GRAVITY, 4e-7);
    near(m.y, s.side, 2e-8);
    near(m.z, -s.up / GRAVITY, 2.3e-6);
    near(m.roll, s.roll, 8e-6);
    near(m.pitch, s.pitch, 1.6e-5);
    near(m.yaw, s.yaw, 1.3e-6);
    const before = legMomentum(s.angle - delta, 1), after = legMomentum(s.angle + delta, 1);
    for (const axis of ['x', 'y', 'z'])
      near(m['p' + axis], (after[axis] - before[axis]) / (2 * delta));
  }
});

test('無風と背風で離台時の脚を半回転入れ替えると横ずれと傾きが反転する', () => {
  for (const weather of ['calm', 'tail']) {
    const f = createFlight(REN_DESIGN, hull, { weather });
    const start = f.current();
    const g = createFlight(REN_DESIGN, hull, { weather,
      releaseDrive: { ...start, crankAngle: start.crankAngle + Math.PI } });
    f.advanceTo(35);
    g.advanceTo(35);
    assert.equal(f.time, 35);
    assert.equal(g.time, 35);
    assert.ok(Math.abs(f.current().right) > .1);
    for (const [i, a] of f.samples.entries()) {
      const b = g.samples[i];
      for (const key of ['right', 'bank', 'heading', 'rollRate', 'yawRate']) near(a[key], -b[key]);
      for (const key of ['speed', 'height', 'pitch', 'cadence']) near(a[key], b[key]);
      near(a.wing.leftTip, b.wing.rightTip);
    }
  }
});
