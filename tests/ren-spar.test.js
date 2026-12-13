import assert from 'node:assert/strict';
import test from 'node:test';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { AIR_DENSITY } from '../src/domain/atmosphere.js';
import { createFlight, poseAt, REN_DESIGN } from '../src/domain/flight.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { createRenSpar, renSpar } from '../src/domain/ren-spar.js';
import { renLiftArm, renSparHeight, renWingChord, renWingResponse } from '../src/domain/ren-wing.js';
import { GRAVITY, RAD_PER_RPM } from '../src/domain/units.js';

const profile = aircraftProfile('ren'), plane = profile.propulsion;
const trim = { height: 1e6, forward: 0, right: 0, pathLength: 0, u: plane.speed, v: 0, w: 0,
  p: 0, q: 0, r: 0, bank: 0, pitch: 0, heading: 0, elevatorDeg: 0, omega: plane.rpm * RAD_PER_RPM };
const model = (wind, options) => poweredFlightDynamics(profile, { edgeRight: 0, edgeForward: 0 }, 'calm', 0, wind, options);
const near = (a, b, tol = 1e-8) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b);

test('巡航時に旧1 G基準と一致し、桁とワイヤを合わせて半翼の力とモーメントが釣り合う', () => {
  const { structure, right } = model().loadsAt(trim, 0);
  const lift = plane.mass * GRAVITY / 2;
  const reference = renWingResponse(lift, lift, {}, plane.mass, GRAVITY);
  near(structure.leftSupport, reference.leftSupport);
  near(structure.leftMoment, reference.leftMoment, .001);
  near(structure.leftTension, structure.rightTension);
  const { sections, tension, wireVertical } = renSpar.inspect(right.forces);
  const root = sections[0], tip = sections.at(-1);
  near(root.up + wireVertical, structure.leftSupport);
  const horizontal = Math.sqrt(tension ** 2 - wireVertical ** 2);
  // Total vertical lift acts at 4L/(3π), dry mass tapers linearly.
  const freeMoment = 16.1 * (lift * 4 / (3 * Math.PI) - 7.47 * GRAVITY * (1/2 - .8/3) / .6);
  near(root.bending + 8.4 * wireVertical - horizontal * (renSparHeight(8.4) - renSparHeight(0)), freeMoment, .002);
  near(tip.up, 0);
  near(tip.bending, 0);
  near(sections.find(s => s.y === 8.4).bending, structure.rightMoment);
});

test('ワイヤは圧縮力を伝えず、剛性を変えても外翼の荷重と全体の反力は変わらない', () => {
  const { left, structure } = model().loadsAt(trim, 0);
  const loose = createRenSpar({ slack: 1 }).inspect(left.forces);
  const soft = createRenSpar({ wireE: 50e9 }).inspect(left.forces);
  const stiff = createRenSpar({ wireE: 200e9 }).inspect(left.forces);
  assert.equal(renSpar.tension(left.forces.map(x => -x)), 0);
  assert.equal(loose.tension, 0);
  assert.ok(soft.tension > 0 && soft.tension < structure.leftTension && structure.leftTension < stiff.tension);
  near(loose.sections[0].up, structure.leftSupport);
  assert.deepEqual(stiff.sections.filter(s => s.y >= 8.4), loose.sections.filter(s => s.y >= 8.4));
  assert.throws(() => createRenSpar({ thickness: .02 }), RangeError);
  assert.throws(() => createRenSpar({ wireE: 0 }), RangeError);
});

test('急旋回時の支持力と外翼曲げを独立した細分積分で検算する', () => {
  const state = { ...trim, pitch: .03, bank: .12, p: .07, q: -.1, r: .04,
    leftTip: -.07, rightTip: .12, leftTipRate: .21, rightTipRate: -.1 };
  for (const density of [AIR_DENSITY, 0]) {
    const m = model(undefined, { omitApparentMass: !density });
    const loads = m.loadsAt(state, 0, .38);
    const rate = m.rates(state, 0, 0, .38, loads);
    const { sp, cp, sb, cb } = loads.axes;
    const normal = -(rate.u - rate.heading * state.v) * sp * cb + (rate.v + rate.heading * state.u) * sb + rate.w * cp * cb;
    const n = 16384, dy = 16.1 / n;
    for (const side of ['left', 'right']) {
      let support = -loads[side].z, bending = 0;
      const sign = side === 'left' ? 1 : -1;
      for (let i = 0; i < n; i++) {
        const y = (i + .5) * dy, f = y / 16.1, chord = renWingChord(y);
        const up = normal + sign * rate.p * y + rate[side + 'TipRate'] * f ** 2.5;
        const apparent = density * dy * Math.PI * chord ** 2 / 4;
        const load = apparent * (loads.axial * state.q - up - (renLiftArm - chord / 4) * rate.q)
          - 7.47 * (1 - .8 * f) / (.6 * n) * (up + GRAVITY * cp * cb);
        support += load;
        bending += load * Math.max(0, y - 8.4);
      }
      const forces = loads[side].forces;
      const edges = [[4.6,8.4],[0,4.6],[8.4,8.7],[8.7,12.7],[12.7,16.1]];
      edges.forEach(([a, b], i) => {
        if (b <= 8.4) return;
        let weight = 0, moment = 0;
        for (let j = 0; j < n; j++) {
          const y = a + (b - a) * (j + .5) / n, w = Math.sqrt(1 - (y / 16.1) ** 2);
          weight += w;
          moment += w * (y - 8.4);
        }
        bending += forces[i] * moment / weight;
      });
      near(loads.structure[side + 'Support'], support, .002);
      near(loads.structure[side + 'Moment'], bending, .003);
    }
  }
});

test('突風の左右を入れ替えると張力、支持力、曲げも左右が入れ替わる', () => {
  const gust = sign => model((_, point) => ({ headwind: 0, updraft: point.right * sign > 3 ? .5 : 0 })).loadsAt(trim, 0).structure;
  const a = gust(-1), b = gust(1);
  for (const key of ['Tension', 'Support', 'Moment']) {
    assert.ok(Math.abs(a['left' + key] - a['right' + key]) > .1);
    near(a['left' + key], b['right' + key]);
    near(a['right' + key], b['left' + key]);
  }
});

test('舵を変えた瞬間にも同じ荷重と角加速度を再現する', () => {
  const m = model(), loads = m.loadsAt(trim, 0);
  for (const turn of [.7, 0, -.3]) {
    const current = m.rates(trim, 0, 0, turn, loads, 300);
    const fresh = m.loadsAt(trim, 0, turn, 300);
    assert.deepEqual(current, m.rates(trim, 0, 0, turn, fresh, 300));
    assert.deepEqual(loads.structure, fresh.structure);
  }
});

test('飛行記録の中間時刻でも左右の張力を補間する', () => {
  const flight = createFlight(REN_DESIGN, [[-1, -.45], [1, -.45], [7, .4]], { weather: 'calm' });
  flight.advanceTo(1);
  const [a,b] = flight.samples;
  const mid = poseAt({ samples: flight.samples, aircraftId: 'ren', duration: 1 }, b.t / 2);
  for (const key of ['leftTension', 'rightTension']) near(mid.wing[key], (a.wing[key] + b.wing[key]) / 2);
});

test('尾翼荷重は操作指令と独立に実舵角を使い、舵角が変わると再計算する', () => {
  const m = model(), loads = m.loadsAt(trim, 0);
  for (const [rudderDeg, elevatorDeg] of [[3.75, 0], [3.75, 2], [-3.75, 2]]) {
    const command = m.rates({ ...trim, rudderDeg, elevatorDeg }, 0, 0, 1, loads);
    const direct = m.rates({ ...trim, elevatorDeg }, 0, 0, rudderDeg / profile.rudderLimitDeg);
    assert.deepEqual(command, direct);
  }
});
