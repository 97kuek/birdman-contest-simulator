import assert from 'node:assert/strict';
import test from 'node:test';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { AIR_DENSITY } from '../src/domain/atmosphere.js';
import { bladeWindModel } from '../src/domain/ren-blade-wind.js';
import { propInertia } from '../src/domain/ren-drive.js';
import { bladeElements } from '../src/domain/ren-propeller.js';
import { RAD_PER_RPM } from '../src/domain/units.js';
import { submergedFraction, waterImpulse } from '../src/domain/water-impulse.js';
import { waterRotor } from '../src/domain/water-rotor.js';
import { windHeightFactor } from '../src/domain/weather.js';

const plane = aircraftProfile('ren').propulsion;
const { strips } = bladeElements(plane);
const air = bladeWindModel(plane, AIR_DENSITY, { perStrip: true });
const spin = plane.rpm * RAD_PER_RPM;
const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);

test('水線が羽根の角を切るときは三角形、水平な羽根は翼弦方向にも徐々に濡れる', () => {
  near(submergedFraction(-.025, .05, .05), .125);
  near(submergedFraction(.025, .05, .05), .875);
  near(submergedFraction(-.02, 0, .08), .25);
  near(submergedFraction(.02, .08, 0), .75);
  for (let i = -100; i <= 100; i++) {
    const d = i / 1000, wet = submergedFraction(d, .04, .12);
    assert.ok(wet >= 0 && wet <= 1);
    near(wet + submergedFraction(-d, .12, .04), 1);
  }
});

test('同じ面積を隠しても先端の方が推力と軸負荷を失い、羽根を入れ替えると偏荷重が逆転する', () => {
  const exposed = strips.map(() => 1);
  function mask(tip) {
    let left = .2 * strips.reduce((sum, { dA }) => sum + dA, 0);
    const fractions = exposed.slice();
    for (let i = 0; left > 0; i++) {
      const j = tip ? strips.length - 1 - i : i;
      fractions[j] = Math.max(0, 1 - left / strips[j].dA);
      left -= strips[j].dA;
    }
    return fractions;
  }
  const run = (a, b) => air(spin, plane.speed, null, [a, b]);
  const root = run(mask(false), exposed), tip = run(mask(true), exposed);
  const opposite = run(exposed, mask(true));
  assert.ok(root.thrust > tip.thrust && root.shaftTorque < tip.shaftTorque);
  assert.ok(tip.moment < 0 && tip.tangent > 0);
  near(tip.moment, -opposite.moment);
  near(tip.tangent, -opposite.tangent);
  near(tip.thrust, opposite.thrust);
  near(tip.shaftTorque, opposite.shaftTorque);
});

test('部分入水時の空気力を停止・風車・駆動時の732条件で誘導速度の二分法と照合する', () => {
  const exact = bladeWindModel(plane, AIR_DENSITY, { direct: true });
  for (let i = 0; i <= 60; i++) {
    const h = i / 40;
    const dry = [strips.map(({ r }) => 1 - submergedFraction(r - h, .05, 0)), strips.map(() => 1)];
    for (const wind of [-1.2, 0, 1.2]) {
      const at = r => plane.speed + wind * windHeightFactor(h - r, 'lake');
      for (const rpm of [0, 109, 144, 220]) {
        const omega = rpm * RAD_PER_RPM;
        const fast = air(omega, at(0), at, dry), fine = exact(omega, at(0), at, dry);
        near(fast.thrust, fine.thrust, 2e-9);
        near(fast.shaftTorque, fine.shaftTorque);
        near(fast.moment, fine.moment);
        near(fast.tangent, fine.tangent);
        assert.ok(-omega * fast.shaftTorque >= fast.propulsion + fast.thrust * fast.induced);
      }
    }
  }
});

test('軸中心で支持した自由回転の減速を機体のロールに二重に加えない', () => {
  const dt = 1 / 960;
  const system = waterImpulse([88, 88, 88, 1600, 106, 1706, 0], dt);
  const rotor = waterRotor(plane, 0, 1000);
  const rates = [0, 0, 0, 0, 0, 0, spin];
  for (const height of [2, 1, 0, -2]) {
    system.reset(rates, rates.map(() => 0));
    const state = { height, propellerAngle: 0, bank: 0, omega: spin };
    const wet = rotor(state, system, rates, () => {
      assert.ok(height > -2);
      return rates;
    }, 1, 0, 1, 0, dt);
    if (height === 1) assert.ok(wet > 0 && wet < .5);
    else near(wet, height === 2 ? 0 : height === 0 ? .5 : 1);
    const u = system.solve(true);
    near(u[3], 0);
    assert.ok(u[6] >= 0 && u[6] < spin);
    const energy = 88 * (u[0]**2 + u[1]**2 + u[2]**2) + 106*u[4]**2 + 1706*u[5]**2 + propInertia*(u[6]-u[3])**2;
    assert.ok(energy < propInertia * spin**2);
  }
});
