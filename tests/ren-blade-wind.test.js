import assert from 'node:assert/strict';
import test from 'node:test';
import { bladeWindModel } from '../src/domain/ren-blade-wind.js';
import { AIR_DENSITY } from '../src/domain/atmosphere.js';
import { bladeWindSweep } from '../analysis/ren-blade-wind.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { CG_HEIGHT } from '../src/domain/aircraft-dynamics.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { levelRunwayTrack, poweredGroundRoll } from '../src/domain/powered-launch.js';
import { RAD_PER_RPM, RADIANS_PER_DEGREE } from '../src/domain/units.js';
import { windHeightFactor } from '../src/domain/weather.js';

const profile = aircraftProfile('ren'), plane = profile.propulsion;
const launch = levelRunwayTrack(profile, 0, 0, 0);
const omega = plane.rpm * RAD_PER_RPM;
const wind = (_, pos) => ({ headwind: 1.2 * windHeightFactor(pos.height, pos.windSurface), updraft: 0 });
const flight = poweredFlightDynamics(profile, launch, 'calm', 0, wind);
const hubOnly = poweredFlightDynamics(profile, launch, 'calm', 0, wind, { uniformRotor: true });

function phase(propellerAngle, model = flight) {
  const state = { right: 0, forward: 0, height: CG_HEIGHT + profile.deckClearance, pathLength: 0,
    pitch: 0, bank: 0, heading: 0, u: plane.speed, v: 0, w: 0, p: 0, q: 0, r: 0, omega, propellerAngle };
  const loads = model.loadsAt(state, 0);
  return { disk: loads.disk, rates: model.rates(state, 0, 0, 0, loads, plane.power) };
}

test('上下で風が違うと下側の推力が増し、半回転しても同じ機首上げになる', () => {
  const bottom = phase(0), top = phase(Math.PI), horizontal = phase(Math.PI / 2);
  assert.ok(bottom.disk.pitch > 0 && bottom.rates.q > horizontal.rates.q);
  assert.ok(bottom.rates.omega < horizontal.rates.omega);
  assert.ok(Math.abs(bottom.rates.q - top.rates.q) < 1e-12);
  assert.ok(Math.abs(bottom.rates.r - top.rates.r) < 1e-12);
  assert.equal(horizontal.disk, null);
  assert.deepEqual(horizontal.rates, phase(Math.PI / 2, hubOnly).rates);
});

test('左右対称の位相で軸負荷とピッチは同じ、ヨーの向きは逆', () => {
  const right = phase(Math.PI / 4), left = phase(-Math.PI / 4);
  assert.equal(right.rates.shaftTorque, left.rates.shaftTorque);
  assert.equal(right.rates.q, left.rates.q);
  assert.ok(right.rates.r < 0 && left.rates.r > 0);
  assert.ok(Math.abs(right.rates.r + left.rates.r) < 1e-12);
});

test('滑走中も実際の羽根角で軸トルクが変化する', () => {
  const ground = poweredGroundRoll(profile, launch, 'calm', 0, wind);
  const load = propellerAngle => ground.forces({ t: 0, speed: plane.speed, travel: 0,
    omega, inputOmega: omega, propellerAngle }, plane.power).shaftTorque;
  assert.equal(load(0), load(Math.PI));
  assert.ok(load(0) < load(Math.PI / 2));
  assert.equal(load(0), phase(0).rates.shaftTorque);
});

test('2枚各30点の直接積分と比較し、風車・逆流・停止を含め仕事と運動量を検算', () => {
  const { count, errors, maxResidual, minLoss } = bladeWindSweep();
  assert.equal(count, 1520);
  assert.ok(errors.thrust < .018 && errors.shaftTorque < .006);
  assert.ok(errors.moment < .023 && errors.induced < .0002);
  assert.ok(maxResidual < 1e-7 && minLoss >= 0);
});

test('斜め流入でも軸に平行な巡航は一致し、横風と半回転で力の向きが決まる', () => {
  const model = poweredFlightDynamics(profile, { ...launch, rotorMode: 'oblique' }, 'calm', 0);
  const state = { right: 0, forward: 0, height: 12, pathLength: 0, pitch: 0, bank: 0,
    heading: 0, u: plane.speed, v: 0, w: 0, p: 0, q: 0, r: 0, omega, propellerAngle: 0 };
  const at = change => model.loadsAt({ ...state, ...change }, 0);
  assert.deepEqual(at({}).derivative, poweredFlightDynamics(profile, launch, 'calm', 0).loadsAt(state, 0).derivative);
  const right = at({ v: 1 }).disk, left = at({ v: -1 }).disk;
  assert.ok(right.side < 0 && right.pitch > 0 && right.yaw < 0);
  assert.equal(right.yaw, plane.shaftForward * right.side);
  assert.equal(right.pitch, right.moment);
  for (const key of ['side', 'yaw', 'pitch']) assert.ok(Math.abs(right[key] + left[key]) < 1e-10);
  const motion = { v: 1, w: -.3, p: .13, q: -.24, r: .09 };
  const field = poweredFlightDynamics(profile, { ...launch, rotorMode: 'oblique' }, 'calm', 0,
    () => ({ headwind: 0, updraft: 0, crosswind: 0 }));
  const angle = .7;
  const a = at({ ...motion, propellerAngle: angle }).disk;
  const b = at({ ...motion, propellerAngle: angle + Math.PI }).disk;
  const c = field.loadsAt({ ...state, ...motion, propellerAngle: angle }, 0).disk;
  for (const key of ['side', 'down', 'pitch', 'yaw', 'thrust', 'shaftTorque']) {
    assert.ok(Math.abs(a[key] - b[key]) < 1e-10, key);
    assert.ok(Math.abs(a[key] - c[key]) < 1e-10, key);
  }
});

test('1区間だけが空中にある時、推力と横力が同じ半径で機首と軸のモーメントを生む', () => {
  const rotor = bladeWindModel(plane, AIR_DENSITY, { perStrip: true });
  const exposed = [new Float64Array(30), new Float64Array(30)];
  for (const blade of [0, 1]) for (const strip of [0, 14, 29]) {
    exposed[blade][strip] = .6;
    const sign = blade ? -1 : 1;
    const r = sign * (strip + 1.5) * .05;
    const disk = rotor(omega, 7, () => ({ axial: 7, sweep: 2 }), exposed, 2);
    assert.ok(Math.abs(disk.moment - r * disk.thrust) < 1e-12);
    assert.ok(Math.abs(disk.shaftTorque - r * disk.tangent) < 1e-12);
    assert.ok(Math.abs(disk.propulsion - 7 * disk.thrust - 2 * disk.tangent) < 1e-12);
    exposed[blade][strip] = 0;
  }
});

test('左右の横風と旋回時の流入を分け、周期平均の横力とヨー減衰を検算する', () => {
  function average(crosswind, yawRate) {
    const model = poweredFlightDynamics(profile, { ...launch, rotorMode: 'oblique' }, 'calm', 0,
      () => ({ headwind: 0, updraft: 0, crosswind }));
    const state = { right: 0, forward: 0, height: 12, pathLength: 0, pitch: 0, bank: 0,
      heading: 0, u: plane.speed, v: 0, w: 0, p: 0, q: 0, r: yawRate, omega };
    const mean = { pitch: 0, yaw: 0, side: 0 };
    for (let i = 0; i < 360; i++) {
      const disk = model.loadsAt({ ...state, propellerAngle: i * RADIANS_PER_DEGREE }, 0).disk;
      for (const key of Object.keys(mean)) mean[key] += disk[key] / 360;
    }
    return mean;
  }
  const right = average(.5, 0), left = average(-.5, 0);
  for (const key of Object.keys(right)) assert.ok(Math.abs(left[key] + right[key]) < 1e-10);
  assert.ok(Math.abs(right.side + 1.764) < .001 && Math.abs(right.pitch - 2.295) < .001);
  assert.ok(Math.abs(right.yaw - plane.shaftForward * right.side) < 1e-10);
  const turn = average(0, .1);
  assert.ok(turn.yaw < plane.shaftForward * turn.side && turn.side < 0);
  assert.ok(average(.5, .1).yaw < right.yaw);
});

test('斜め流入の972条件で二分法、軸仕事、運動量を照合する', () => {
  const fast = bladeWindModel(plane, AIR_DENSITY, { perStrip: true });
  const direct = bladeWindModel(plane, AIR_DENSITY, { direct: true });
  const mass = 2 * AIR_DENSITY * Math.PI * plane.radius ** 2;
  const limits = { thrust: 2e-9, shaftTorque: 1e-9, moment: 1e-9, tangent: 1e-9, induced: 2e-8 };
  for (const hub of [-2, -.5, 0, .25, 1, 3, 5, 7.2, 10]) for (const rpm of [0, 20, 70, 110, 144, 190]) {
    const spin = rpm * RAD_PER_RPM;
    for (const cross of [.01, .2, .5, 1, 2, 3]) for (const rate of [0, .2, -.2]) {
      const at = r => ({ axial: hub + r * rate, sweep: cross - r * rate });
      const result = fast(spin, hub, at, null, cross);
      const fine = direct(spin, hub, at, null, cross);
      for (const [key, limit] of Object.entries(limits)) {
        assert.ok(Math.abs(result[key] - fine[key]) < limit, key);
      }
      const { induced, thrust, propulsion, shaftTorque } = result;
      const momentum = mass * induced * Math.hypot(Math.max(0, hub) + induced, cross);
      assert.ok(Math.abs(thrust - momentum) < 1e-7);
      assert.ok(-spin * shaftTorque >= propulsion + induced * thrust);
    }
  }
});
