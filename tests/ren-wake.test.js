import test from 'node:test';
import assert from 'node:assert/strict';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { releaseState } from '../src/domain/aircraft-dynamics.js';
import { launchProfile } from '../src/domain/launch.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { createWake, advanceWake } from '../src/domain/ren-aerodynamics.js';
import { REN_TAIL } from '../src/domain/ren-tail.js';
import { propellerModel } from '../src/domain/powered-cruise.js';
import { createSlipstream, slipStart, convect, downStart, sideStart, gustStart, modalWash, transportCells } from '../src/domain/ren-wake.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const profile = aircraftProfile('ren'), plane = profile.propulsion, launch = launchProfile();
const trim = { ...releaseState(launch, true, true, profile), height: 1e6,
  u: plane.speed, w: 0, omega: plane.rpm * RAD_PER_RPM, wake: createWake() };
const near = (a, b, tolerance = 1e-10) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);

test('楕円荷重は水平尾翼で下向き、左右非対称な荷重は垂直尾翼で横向きに作用する', () => {
  for (let n = 1; n <= 6; n++) {
    for (const vertical of [false, true]) {
      const surface = vertical ? REN_TAIL.vertical : REN_TAIL.horizontal;
      const gain = modalWash(plane, surface, n, vertical, .15);
      if (vertical !== (n % 2 === 0)) near(gain, 0);
      else {
        if (n <= 2) assert.ok(gain > 0);
        const refined = modalWash(plane, surface, n, vertical, .15, 4096, 128);
        near(gain / refined, 1, .001);
      }
    }
  }
});

test('主翼後流の平均到達時間は尾翼アーム÷速度に一致し、逆向きの先行応答を生じない', () => {
  const dt = 1 / 120;
  for (const speed of [4, plane.speed, 12]) {
    for (const [start, { arm }] of [[downStart, REN_TAIL.horizontal], [sideStart, REN_TAIL.vertical]]) {
      let state = createWake(), previous = 0, delay = 0;
      const rates = createWake();
      for (let k = 0; k < 1200; k++) {
        const y = convect(state, rates, start, 1, speed, arm);
        const mid = advanceWake(state, rates, dt / 2);
        delay += (1 - convect(mid, rates, start, 1, speed, arm)) * dt;
        state = advanceWake(state, rates, dt);
        assert.ok(y >= previous && y <= 1);
        previous = y;
      }
      near(delay, arm / speed, 1e-8);
      near(previous, 1);
      assert.equal(state.filter(Boolean).length, transportCells);
    }
  }
});

test('設計巡航の釣り合いを維持し、後流は別の試技や停止機体に持ち越さない', () => {
  const dynamics = poweredFlightDynamics(profile, launch, 'calm', 0);
  const before = dynamics.rates(trim, 0, 0, 0);
  for (const k of ['p', 'q', 'r', 'u', 'v', 'w']) near(before[k], 0, 1e-8);
  for (const derivative of before.wake) near(derivative, 0);
  const wake = createWake().fill(.03, downStart, gustStart);
  const stopped = dynamics.loadsAt({ ...trim, wake, u: 0 }, 0);
  near(stopped.downwash, 0);
  near(stopped.sidewash, 0);
  const withHistory = dynamics.rates({ ...trim, wake }, 0, 0, 0);
  assert.ok(withHistory.q > 0 && withHistory.r < 0);
  assert.deepEqual(dynamics.rates(trim, 0, 0, 0), before);
});

test('片翼の上昇風では後流が遅れて届き、左右を反転すると横流れだけ符号が変わる', () => {
  function step(side) {
    const gust = (_, pos) => ({ headwind: 0, updraft: side * (pos.right - launch.edgeRight) > 3 ? .5 : 0 });
    const model = poweredFlightDynamics(profile, launch, 'calm', 0, gust);
    const start = model.loadsAt(trim, 0);
    near(start.downwash, 0);
    near(start.sidewash, 0);
    const state = { ...trim };
    for (let k = 0; k < 180; k++) {
      const loads = model.loadsAt(state, k / 120);
      state.wake = advanceWake(state.wake, loads.wakeRate, 1 / 120);
    }
    return model.loadsAt(state, 1.5);
  }
  const left = step(-1), right = step(1);
  assert.ok(Math.abs(left.downwash) > .001 && Math.abs(left.sidewash) > .001);
  near(left.downwash, right.downwash);
  near(left.sidewash, -right.sidewash);
});

const wash = createSlipstream(plane);
const vi = propellerModel(plane)(trim.omega, plane.speed, plane.power).induced;
const dt = 1 / 120;

function advanceWash(state, speed, input, rate, flow, rollRate) {
  wash(speed, input, state, rate, flow, rollRate);
  const mid = advanceWake(state, rate, dt / 2);
  const result = wash(speed, input, mid, rate, flow, rollRate);
  return { result, next: advanceWake(state, rate, dt) };
}

test('巡航時の後流は各尾翼で流量を保存し、主翼の履歴と干渉しない', () => {
  const state = createWake(vi), rate = createWake();
  const { horizontal, vertical } = REN_TAIL;
  const result = wash(plane.speed, vi, state, rate);
  assert.ok(rate.every(x => x === 0));
  assert.ok(state.slice(0, slipStart).every(x => x === 0));
  const hr = Math.hypot(result.horizontalFraction * horizontal.span / 2, horizontal.height - plane.shaftHeight);
  const vr = vertical.height - vertical.span / 2 - plane.shaftHeight + result.verticalFraction * vertical.span;
  for (const [r, speed] of [[hr, result.horizontal], [vr, result.vertical]]) {
    assert.ok(r < plane.radius && speed > vi && speed < 2 * vi);
    near(r * r * (plane.speed + speed), plane.radius ** 2 * (plane.speed + vi));
  }
});

test('プロペラの微小な増速が水平・垂直尾翼に届く平均時間は流速からの積分に一致する', () => {
  const rate = createWake(), input = vi + 1e-5;
  const initial = wash(plane.speed, vi), final = wash(plane.speed, input);
  const delay = { horizontal: 0, vertical: 0 };
  let state = createWake(vi);
  for (let k = 0; k < 6 / dt; k++) {
    const { result, next } = advanceWash(state, plane.speed, input, rate);
    for (const key of Object.keys(delay)) {
      delay[key] += dt * (final[key] - result[key]) / (final[key] - initial[key]);
    }
    state = next;
  }
  for (const key of Object.keys(delay)) {
    const dz = (plane.shaftForward + REN_TAIL[key].arm) / 4096;
    let time = 0;
    for (let j = 0; j < 4096; j++) {
      const z = (j + .5) * dz;
      time += dz / (plane.speed + vi * (1 + z / Math.hypot(z, plane.radius)));
    }
    near(delay[key], time, 1e-4);
  }
  assert.ok(delay.horizontal < delay.vertical);
});

test('静止中の予回転でも後流が伝わり、逆流で抜け、風車状態で減速する', () => {
  let state = createWake();
  const rate = createWake();
  function run(speed, induction, seconds) {
    for (let i = 0; i < seconds / dt; i++) state = advanceWash(state, speed, induction, rate).next;
    return wash(speed, induction, state, rate);
  }
  near(run(0, 1.2, .25).horizontal, 0, 1e-6);
  assert.ok(run(0, 1.2, 10).vertical > 2);
  assert.equal(run(-3.5, 0, 8).verticalFraction, 0);
  assert.ok(state.slice(slipStart).every(x => Math.abs(x) < 1e-8));
  assert.ok(run(plane.speed, -.02, 4).vertical < 0);
});

test('回転数が変わった瞬間の尾翼荷重は到達済みの後流で決まる', () => {
  const model = poweredFlightDynamics(profile, { ...launch, rotorMode: 'oblique' }, 'calm', 0);
  function traceAt(omega, induction) {
    const trace = {};
    model.rates({ ...trim, omega, wake: createWake(induction), rudderDeg: 3, elevatorDeg: 2 }, 0, 0, 0, undefined, 0, trace);
    return trace;
  }
  const cruise = traceAt(trim.omega, vi), cut = traceAt(0, vi), clear = traceAt(0, 0);
  assert.ok(cruise.induced > cut.induced);
  for (const key of ['tailNormalN', 'finSideN']) {
    near(cruise[key], cut[key]);
    assert.ok(Math.abs(clear[key] - cut[key]) > .01);
  }
});

// Hold the airframe still and keep the rotor induction constant to isolate
// the motion of the wash from blade loads, weathervaning and trim changes.
function skewedWake(side, down = 0, p = 0, q = 0, r = 0) {
  const flowAt = surface => {
    const distance = plane.shaftForward + surface.arm;
    return { side: side - r * distance + p * (surface.height - plane.shaftHeight), down: down + q * distance };
  };
  const flow = { hub: { side, down }, tailFlow: flowAt(REN_TAIL.horizontal), finFlow: flowAt(REN_TAIL.vertical) };
  const rate = createWake();
  let state = createWake(vi);
  for (let i = 0; i < 6 / dt; i++) {
    state = advanceWash(state, plane.speed, vi, rate, flow, p).next;
  }
  return { state, ...wash(plane.speed, vi, state, rate, flow, p) };
}

test('一様横風で後流のずれは風速と到達時間の積になり、風下側に荷重が寄る', () => {
  const left = skewedWake(1), right = skewedWake(-1), calm = skewedWake(0);
  near(left.hRight, -.998268, .0001);
  near(left.vRight, -1.104649, .0001);
  near(left.horizontalArm, -right.horizontalArm);
  near(left.verticalArm, right.verticalArm);
  assert.ok(left.horizontalArm < 0 && left.verticalArm > 0);
  for (const key of ['horizontalFraction', 'verticalFraction']) {
    near(left[key], right[key]);
    assert.ok(left[key] < calm[key]);
  }
  const strong = skewedWake(1.5);
  near(strong.verticalFraction, 0);
  near(strong.verticalArm, 0);
  assert.ok(strong.horizontalFraction > .5);
  near(skewedWake(4).horizontalFraction, 0);
});

test('機体軸での後流変位はロールを二重に数えず、ピッチとヨーで対応する方向に曲がる', () => {
  const roll = skewedWake(0, 0, .4);
  near(roll.vRight, 0);
  near(roll.hDown, 0);
  const yaw = skewedWake(0, 0, 0, 0, .1), pitch = skewedWake(0, 0, 0, .1, 0);
  near(yaw.hRight, -pitch.hDown);
  near(yaw.vRight, -pitch.vDown);
  assert.ok(yaw.vRight > yaw.hRight && yaw.hRight > 0);
  const up = skewedWake(0, 1), down = skewedWake(0, -1);
  near(up.hDown, -down.hDown);
  assert.ok(up.verticalFraction > down.verticalFraction && up.horizontalFraction > down.horizontalFraction);
});

test('水平尾翼の後流が左右にずれると、同じ舵角で追加のロールとヨーだけが反転する', () => {
  const model = poweredFlightDynamics(profile, { ...launch, rotorMode: 'oblique' }, 'calm', 0);
  function reaction(side) {
    const state = { ...trim, wake: skewedWake(side).state, elevatorDeg: 4 };
    const trace = {};
    const rates = model.rates(state, 0, 0, 0, undefined, plane.power, trace);
    return { ...trace, ...rates };
  }
  const left = reaction(1), right = reaction(-1);
  near(left.q, right.q);
  near(left.washRoll, -right.washRoll);
  near(left.rollTorque, left.washRoll);
  near(left.r, -right.r);
  assert.ok(left.washRoll < 0 && Math.abs(left.r) > 1e-8);
});

test('横風を当てた瞬間は後流の位置が連続し、翼に到達した偏向はラダー荷重に反映される', () => {
  const wind = () => ({ headwind: 0, updraft: 0, crosswind: 1 });
  const model = poweredFlightDynamics(profile, { ...launch, rotorMode: 'oblique' }, 'calm', 0, wind);
  const state = { ...trim, wake: createWake(vi) };
  function response() {
    const a = {}, b = {};
    model.rates({ ...state, rudderDeg: -1 }, 0, 0, 0, undefined, plane.power, a);
    model.rates({ ...state, rudderDeg: 1 }, 0, 0, 0, undefined, plane.power, b);
    return { ...a, slope: (a.finSideN - b.finSideN) / 2 };
  }
  const first = response();
  near(first.hRight, 0);
  near(first.vRight, 0);
  for (let i = 0; i < 4 / dt; i++) {
    const rates = model.rates(state, 0, 0, 0);
    state.wake = advanceWake(state.wake, rates.wake, dt);
  }
  const later = response();
  assert.ok(later.hRight < -.99 && later.vRight < -1.1);
  assert.ok(later.slope > 0 && later.slope < first.slope);
  assert.ok(later.verticalFraction < first.verticalFraction);
});

test('全遊動ラダーの循環は有限翼の初期応答から定常値に近づき、中立復帰後も残る', () => {
  const model = poweredFlightDynamics(profile, launch, 'calm', 0);
  const steady = poweredFlightDynamics(profile, launch, 'calm', 0, undefined, { instantRudder: true });
  const { area, span } = REN_TAIL.vertical;
  const k = 2 * area / (.8 * span ** 2);
  for (const sign of [-1, 1]) {
    const state = { ...trim, rudderDeg: sign * 2, wake: createWake() };
    const reference = {}, trace = {};
    steady.rates(state, 0, 0, 0, undefined, plane.power, reference);
    const step = () => {
      const rates = model.rates(state, 0, 0, 0, undefined, plane.power, trace);
      state.wake = advanceWake(state.wake, rates.wake, 1 / 120);
      return trace.finSideN / reference.finSideN;
    };
    const first = step();
    near(first, (1 + k) / (2 + k));
    for (let i = 0; i < 120; i++) step();
    const afterOneSecond = step();
    assert.ok(afterOneSecond > first && afterOneSecond < 1);
    for (let i = 0; i < 1800; i++) step();
    near(step(), 1, 1e-6);
    state.rudderDeg = 0;
    near(step(), 1 - first, 1e-6);
    assert.ok(state.wake.slice(0, slipStart - 2).every(x => Math.abs(x) < 1e-8));
  }
});
