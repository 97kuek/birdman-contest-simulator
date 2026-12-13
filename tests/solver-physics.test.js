import assert from 'node:assert/strict';
import test from 'node:test';
import { breezeAt, WIND_GRID_SIZE, windGrid } from '../src/domain/lake-breeze.js';
import { groundEffectFactor } from '../src/domain/aircraft-dynamics.js';
import { createWake } from '../src/domain/ren-aerodynamics.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { releaseState } from '../src/domain/aircraft-dynamics.js';
import { airViscosity, flightDensity, moistAirDensity, scenarioClimate } from '../src/domain/atmosphere.js';
import { advanceState, launchProfile } from '../src/domain/flight.js';
import { AIR_DENSITY, propellerThrust, propellerModel } from '../src/domain/powered-cruise.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { renPanels, rollAndBend } from '../src/domain/ren-wing.js';
import { riderReaction } from '../src/domain/ren-rider-motion.js';
import { legMomentum } from '../src/domain/ren-legs.js';
import { propTurnsPerCrank } from '../src/domain/ren-drive.js';
import { renInertia } from '../src/domain/ren-inertia.js';
import { GRAVITY, RAD_PER_RPM } from '../src/domain/units.js';

const profile = aircraftProfile('ren'), plane = profile.propulsion;
const origin = { edgeRight: 0, edgeForward: 0 };
const level = { wake: createWake(), ...releaseState(launchProfile(), true, true, profile), right: 0, forward: 0,
  u: plane.speed, w: 0, omega: plane.rpm * RAD_PER_RPM, propellerAngle: 0, height: 10 };
const close = (a, b, tolerance = 1e-10) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);

test('気温・湿度・気圧に従う密度を翼とプロペラが共有し、無風の設計点は保存する', () => {
  const air = { celsius: 15, humidity: 0 };
  close(moistAirDensity(air), 1.225, .0001);
  assert.ok(moistAirDensity({ ...air, humidity: 1 }) < moistAirDensity(air));
  assert.ok(moistAirDensity({ ...air, pressurePa: 95000 }) < moistAirDensity(air));
  assert.throws(() => moistAirDensity({ ...air, humidity: 2 }), RangeError);
  assert.throws(() => moistAirDensity({ ...air, pressurePa: 0 }), RangeError);
  assert.equal(flightDensity('reference', 2, 1.164), 1.164);
  const day = flightDensity('day-normal', 0, AIR_DENSITY);
  assert.ok(day < flightDensity('night-normal', 0, AIR_DENSITY));
  for (const weather of ['calm', 'day-normal', 'night-hard']) {
    const density = flightDensity(weather, 0, AIR_DENSITY);
    const model = poweredFlightDynamics(profile, origin, weather, 0, () => ({ headwind: 0, updraft: 0 }));
    // Match Reynolds number across climates before testing dynamic-pressure scaling.
    const celsius = weather === 'calm' ? 15 : scenarioClimate(weather, 0).celsius;
    const ratio = AIR_DENSITY / density * airViscosity(celsius) / airViscosity(15);
    const matched = model.loadsAt({ ...level, u: plane.speed * ratio }, 0);
    close(matched.lift, profile.mass * GRAVITY * density / AIR_DENSITY * ratio ** 2);
    if (weather !== 'calm') assert.ok(Math.abs(model.loadsAt(level, 0).lift - matched.lift / ratio ** 2) > .01);
    const rotor = propellerModel(plane, density);
    close(rotor(level.omega, plane.speed, plane.power).thrust, plane.thrust * density / AIR_DENSITY);
  }
});

test('静止から高速まで推力と誘導速度から入力した円板出力が復元できる', () => {
  const area = Math.PI * plane.radius ** 2;
  for (const speed of [0, .001, 1, 2, 7.2, 20]) for (const power of [0, .01, 1, 100, 203, 300, 500]) {
    for (const density of [.95, 1.16, 1.225]) {
      const thrust = propellerThrust(area, speed, power, density);
      const induced = (Math.sqrt(speed ** 2 + 2 * thrust / (density * area)) - speed) / 2;
      close(thrust * (speed + induced), power);
    }
  }
});

test('分割した楕円荷重の面積と一次モーメントを保存し、翼端だけの突風で外翼の曲げが増える', () => {
  close(renPanels.reduce((sum, p) => sum + 2 * p.fraction, 0), 1);
  close(renPanels.reduce((sum, p) => sum + 2 * p.fraction * p.arm, 0), 2 * plane.span / (3 * Math.PI));
  const load = side => poweredFlightDynamics(profile, origin, 'calm', 0, (_, pos) => ({
    headwind: 0, updraft: side * pos.right > 12.7 ? .5 : 0,
  })).loadsAt(level, 0);
  const right = load(1), left = load(-1), base = load(0);
  assert.ok(right.rollMoment < 0 && right.structure.rightMoment > base.structure.rightMoment);
  // A local gust changes downwash on the opposite wing, too.
  close(right.left.lift, left.right.lift);
  const remote = Math.abs(right.left.lift - base.left.lift);
  assert.ok(remote > 0 && remote < .01 * (right.right.lift - base.right.lift));
  close(right.rollMoment, -left.rollMoment);
  close(right.structure.rightMoment, left.structure.leftMoment);
  close(base.structure.leftTipAcceleration, 0);
});

test('ロールとたわみの連成で外力モーメントと一般化力の釣り合いを満たす', () => {
  // Independent midpoint integration of the assumed tapered wing mass.
  let coupling = 0, modalMass = 0, inertia = 0;
  const n = 10000;
  for (let i = 0; i < n; i++) {
    const x = (i + .5) / n, arm = x * plane.span / 2, bend = x ** 2.5;
    const dm = .45 * 33.2 / 2 * (1 - .8 * x) / (.6 * n);
    coupling += dm * arm * bend;
    modalMass += dm * bend ** 2;
    inertia += 2 * dm * arm ** 2;
  }
  const { p, leftTipRate: l, rightTipRate: r } = rollAndBend(42, profile.rollInertia,
    { leftTipAcceleration: -1, rightTipAcceleration: 2 });
  close(inertia * p + coupling * (l - r), 42, 1e-5);
  close(l + p * coupling / modalMass, -1, 1e-6);
  close(r - p * coupling / modalMass, 2, 1e-6);
});

test('車輪の接地衝撃で接触点の鉛直速度をゼロにし、運動エネルギーを増やさない', () => {
  const { wheelImpact } = renInertia(profile);
  const energy = (w, q, p) => profile.mass * w ** 2 + profile.pitchInertia * q ** 2 + profile.rollInertia * p ** 2;
  for (const aft of profile.wheelStations) for (const side of [-.1, 0, .1]) {
    const hit = wheelImpact(aft, side, -.4, .03, -.1);
    const w = -.4 + hit.vertical, q = .03 + hit.pitch, p = -.1 + hit.roll;
    close(w - aft * q - side * p, 0);
    assert.ok(energy(w, q, p) < energy(-.4, .03, -.1));
    close(wheelImpact(aft, side, .4, .03, -.1).vertical, 0);
  }
});

test('聯の旋回中の片翼突風で積分刻みを半減すると解が収束する', () => {
  const model = poweredFlightDynamics(profile, origin, 'calm', 0, (_, pos, t) => ({
    headwind: 0, updraft: t <= 1 && pos.right > 0 ? .5 * Math.sin(Math.PI * t) ** 2 : 0,
  }));
  const transfer = riderReaction(profile, model.inertia);
  function run(hz) {
    let s = level;
    for (let i = 0; i < hz * 5; i++) {
      const mid = advanceState(s, model.rates(s, i / hz, 0, .3), .5 / hz, 0, transfer);
      s = advanceState(s, model.rates(mid, (i + .5) / hz, 0, .3), 1 / hz, 0, transfer);
    }
    return s;
  }
  const coarse = run(60), normal = run(120), fine = run(240);
  for (const key of ['bank', 'heading', 'height', 'leftTip', 'rightTip']) {
    assert.ok(Math.abs(normal[key] - fine[key]) < Math.abs(coarse[key] - normal[key]) / 2);
    close(normal[key], fine[key], .0001);
  }
});

test('風の格子が負座標でも周期的につながり、対地高度から求める誘導抗力比が従来式と一致する', () => {
  const n = WIND_GRID_SIZE;
  const field = { cellMetres: 1, head: 0, cross: 0, along: 1, lateral: 1, vertical: 1 };
  for (const x of [-n - 1, -1, 0, n - 1, n, n + 1]) {
    const index = ((x % n) + n) % n;
    const wind = breezeAt(field, x, x, 0);
    close(wind.headwind, 2 * windGrid[4 * (index * n + index)] / 255 - 1);
    assert.deepEqual(breezeAt(field, x + .25, x - .5, 0), breezeAt(field, x + .25 - n, x - .5 + n, 0));
  }
  for (const height of [-1, 0, .1, 1, 10, 100, 1e6]) {
    const ratio = 33 * (Math.max(0, height) / plane.span) ** 1.5;
    close(groundEffectFactor(height, plane.span), (.23 + ratio) / (1 + ratio), 1e-14);
  }
});

test('脚だけを瞬時に止める極限で並進と回転の運動量が機体に移り、空転中のペラには引かれない', () => {
  // Isolate the rigid frame without apparent mass or wing modes.
  const { mass, rollInertia: ix, pitchInertia: iy } = profile;
  const transfer = riderReaction(profile, {
    impulseResponse: (normal, pitch, roll) => ({
      normal: normal / mass, pitch: pitch / iy, roll: roll / ix, left: 0, right: 0,
    }),
  });
  for (let i = 0; i < 36; i++) {
    const crankAngle = i * Math.PI / 18;
    const s = { ...level, crankAngle, inputOmega: level.omega, leftTipRate: 0, rightTipRate: 0 };
    const m = legMomentum(crankAngle, s.inputOmega / propTurnsPerCrank);
    const next = { ...s, inputOmega: 0 };
    transfer(s, next, 0);
    const { p, q, r } = next;
    const x = next.u - s.u, y = next.v - s.v, z = s.w - next.w;
    close(mass*x + q*m.z - r*m.y, m.px, 1e-7);
    close(mass*y + r*m.x - p*m.z, m.py, 1e-7);
    close(mass*z + p*m.y - q*m.x, m.pz, 1e-7);
    close(ix*p + m.y*z - m.z*y, m.roll, 1e-7);
    close(iy*q + m.z*x - m.x*z, m.pitch, 1e-7);
    close((ix+iy)*r + m.x*y - m.y*x, m.yaw, 1e-7);
    const coast = { ...next, omega: 0 };
    transfer(next, coast, 0);
    assert.deepEqual(coast, { ...next, omega: 0 });
  }
});
