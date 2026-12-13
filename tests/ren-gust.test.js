import assert from 'node:assert/strict';
import test from 'node:test';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { advanceWake, createWake, renAerodynamics } from '../src/domain/ren-aerodynamics.js';
import { gustResponse, gustStart } from '../src/domain/ren-wake.js';
import { renLiftArm } from '../src/domain/ren-wing.js';
import { lakeWaves } from '../src/domain/lake-waves.js';
import { windAt } from '../src/domain/weather.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const profile = aircraftProfile('ren'), plane = profile.propulsion;
const trim = { forward: 0, right: 0, height: 8, heading: 0, pathLength: 0, bank: 0, pitch: 0,
  u: plane.speed, v: 0, w: 0, p: 0, q: 0, r: 0, omega: plane.rpm * RAD_PER_RPM };
const launch = { edgeRight: 0, edgeForward: 0 };
const near = (a, b, tolerance = 1e-10) => assert.ok(Math.abs(a-b) < tolerance, a + ' vs ' + b);

test('前縁突風の揚力はゼロからKüssner応答で増加し、機体運動にはJones応答だけが働く', () => {
  const aero = renAerodynamics(plane);
  for (const panel of [aero.panels[1], aero.panels.at(-1)]) {
    const v = plane.speed, reduced = 2*v/panel.chord;
    const angle = .0005;
    const base = panel.forces(v, 0).lift, increment = panel.forces(v, angle).lift - base;
    const rate = createWake();
    let wake = createWake();
    const force = x => {
      const gust = gustResponse(x, rate, gustStart, angle, reduced);
      return panel.forces(v, angle + gust, x, rate, 0, undefined, gust).lift;
    };
    const hz = 480;
    for (let i = 0; i <= hz; i++) {
      const t = i*reduced/hz;
      const motion = 1 - .165*Math.exp(-.0455*t) - .335*Math.exp(-.3*t);
      const wind = 1 - .5*Math.exp(-.13*t) - .5*Math.exp(-t);
      near((force(wake) - base) / increment, motion + wind, .0001);
      force(advanceWake(wake, rate, .5/hz));
      wake = advanceWake(wake, rate, 1/hz);
    }
    assert.ok(wake.slice(gustStart + 2).every(v => v === 0));
  }
});

test('翼の前縁だけが突風に入ってから揚力が立ち上がり、翼幅方向だけで波を平均する', () => {
  const points = [];
  function wind(_, position) {
    if (position.patch?.chord === 0) points.push(position);
    return { headwind: 0, updraft: position.right < -9 && position.forward > .15 ? .2 : 0 };
  }
  const model = poweredFlightDynamics(profile, launch, 'calm', 0, wind, { waveFlow() {} });
  const state = { ...trim, wake: createWake() };
  const start = model.loadsAt(state, 0);
  near(start.rollMoment, 0);
  const { stations } = renAerodynamics(plane);
  assert.equal(points.length, stations.length);
  for (const [i, { panel, sign }] of stations.entries()) {
    near(points[i].forward, renLiftArm + .25 * panel.chord);
    near(points[i].patch.width, panel.end - panel.start);
    const j = gustStart + 2*i;
    assert.equal(start.wakeRate[j] > 0, sign < 0 && panel.arm > 9);
    near(start.wakeRate[j], .13 * start.wakeRate[j+1]);
  }
  const wake = advanceWake(state.wake, start.wakeRate, 1/120);
  assert.ok(model.loadsAt({ ...trim, wake }, 1/120).rollMoment > 0);
  assert.deepEqual(state.wake, createWake());
});

test('定常の上昇風では左右の誘導を含む定常解に戻り、逆流では突風の履歴を当てない', () => {
  const wind = (_, point) => ({ headwind: 0, updraft: point.right > 3 ? .2 : 0 });
  const model = poweredFlightDynamics(profile, launch, 'calm', 0, wind);
  const expected = model.loadsAt(trim, 0);
  const s = { ...trim, wake: createWake() };
  const dt = 1/120;
  for (let i = 0; i < 30/dt; i++) {
    const rate = model.rates(s, i*dt, 0, 0);
    s.wake = advanceWake(s.wake, rate.wake, dt);
  }
  const settled = model.loadsAt(s, 30);
  for (const k of ['lift','drag','rollMoment','pitchMoment']) near(settled[k], expected[k], 1e-6);
  const reverse = { ...s, u: -s.u };
  const reference = { ...reverse, wake: s.wake.slice() };
  reference.wake.fill(0, gustStart);
  near(model.loadsAt(reverse, 30).lift, model.loadsAt(reference, 30).lift);
});

test('事前に選んだ風場でも各点で風と波を引き直す場合と同じ力・モーメント・後流になる', () => {
  for (const [weather, windSurface] of [['day-hard', 'lake'], ['night-normal', 'lake'], ['day-easy', 'runway']]) {
    const offset = 7.25;
    const site = { ...launch, windSurface, windTimeOffset: 2.5 };
    const waveFlow = lakeWaves(weather, offset).airAt;
    const live = poweredFlightDynamics(profile, site, weather, offset, windAt, { waveFlow });
    const reference = poweredFlightDynamics(profile, site, weather, offset, (mode, point, t) =>
      windAt(mode, { ...point, waveFlow: null, waveAir: true,
        patch: point.patch && { ...point.patch, verticalOnly: false } }, t), { waveFlow });
    for (const height of [.3, 3, 10, 20]) {
      const state = { ...trim, height, bank: .07, pitch: -.02, heading: .43, p: -.11, r: .04,
        right: -36.2, forward: 84, propellerAngle: .72, wake: createWake() };
      assert.deepEqual(live.loadsAt(state, 4), reference.loadsAt(state, 4));
    }
  }
});
