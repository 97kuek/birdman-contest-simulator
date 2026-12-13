import assert from 'node:assert/strict';
import test from 'node:test';
import { liftingLine } from '../src/domain/lifting-line.js';
import { CRUISE_AIRCRAFT } from '../src/domain/powered-cruise.js';
import { createWake, renAerodynamics } from '../src/domain/ren-aerodynamics.js';
import { gustStart, separationStart } from '../src/domain/ren-wake.js';
import { renPanels } from '../src/domain/ren-wing.js';

const plane = CRUISE_AIRCRAFT.ren;
const strips = renPanels.flatMap(p => [{ ...p, y: -p.arm }, { ...p, y: p.arm }]);
const close = (a, b, epsilon = 1e-12) => assert.ok(Math.abs(a - b) < epsilon, a + ' vs ' + b);
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const apply = (load, modes) => {
  const out = new Float64Array(load.length);
  liftingLine(renPanels, plane.span, 1, modes)(load, out);
  return out;
};

test('楕円荷重の吹き下ろしは一定、左右差の第2項は一次モーメントに比例する', () => {
  const ellipse = strips.map(p => p.fraction);
  for (const w of apply(ellipse)) close(w, 1);
  const skew = strips.map(p => p.y * p.fraction);
  const h2 = strips.map(p => 4 * p.y / plane.span);
  const wash = apply(skew, 2);
  for (const [i, w] of wash.entries()) close(w, 2 * h2[i] * dot(skew, h2));
  assert.throws(() => apply(skew, 0), RangeError);
});

test('分布荷重の誘導抗力がフーリエ積分と一致し、相互作用が対称になる', () => {
  const x = strips.map((p, i) => Math.sin(3 * i) * p.fraction);
  const y = strips.map((p, i) => Math.cos(5 * i) * p.fraction);
  close(dot(x, apply(y)), dot(y, apply(x)));
  // Independent midpoint quadrature over each angular interval.
  let energy = 0;
  for (let n = 1; n <= 6; n++) {
    const means = strips.map(({ start, end, y, fraction }) => {
      const angle = r => Math.acos(Math.sign(y) * 2 * r / plane.span);
      const a = angle(start), step = (angle(end) - a) / 4096;
      let sum = 0;
      for (let k = 0; k < 4096; k++) {
        const theta = a + (k + .5) * step;
        sum += Math.sin(n * theta) * Math.sin(theta);
      }
      return 2 * sum * Math.abs(step) / (Math.PI * fraction);
    });
    energy += n * dot(x, means) ** 2;
  }
  close(dot(x, apply(x)), energy, 1e-8);
  assert.ok(energy > dot(x, apply(x, 1)));
});

test('片側の失速・折損と不均一な水面効果でも全翼の誘導抗力は非負で、反復履歴を持ち越さない', () => {
  const aero = renAerodynamics(plane);
  const trim = aero.polar(plane.speed, 0);
  const wake = createWake(), rate = createWake();
  for (let k = 0; k <= 100; k++) {
    for (const [i, s] of aero.stations.entries()) {
      s.speed = Math.max(0, 7 + 10 * Math.cos(i + k));
      s.alpha = .45 * Math.sin(i - k);
      s.fold = s.sign < 0 && s.panel.beyondWire ? k / 100 : 0;
      s.ground = s.sign > 0 ? .23 : 1;
    }
    assert.ok(aero.solve(wake, rate) < 1e-10);
    assert.ok(aero.stations.reduce((sum, s) => sum + s.inducedDrag, 0) >= 0);
    assert.ok(rate.every(Number.isFinite));
  }
  assert.deepEqual(wake, createWake());
  assert.deepEqual(aero.polar(plane.speed, 0), trim);
});

test('旋回による左右の微小速度差を縮めても誘導抗力の勾配が変わらない', () => {
  const aero = renAerodynamics(plane);
  function slope(yawRate) {
    for (const s of aero.stations) s.speed = plane.speed - s.sign * s.panel.arm * yawRate;
    aero.solve(createWake(), createWake());
    return aero.stations.reduce((sum, s) => sum + s.sign * s.panel.arm * s.inducedDrag, 0) / yawRate;
  }
  const coarse = slope(1e-5), fine = slope(1e-7);
  assert.ok(coarse < 0);
  close(fine / coarse, 1, 1e-5);
});

test('加速した反復解を元の揚力線方程式に戻して照合する', () => {
  const factor = plane.area / (Math.PI * .85 * plane.span ** 2);
  const history = createWake().map((_, i) => .2 * Math.cos(i));
  for (const modes of [1, 2, 6, 10]) {
    const aero = renAerodynamics(plane, undefined, undefined, modes);
    const gust = history.slice();
    for (const [i, s] of aero.stations.entries()) {
      gust[gustStart + 2*i] = .12 * s.sign;
      gust[separationStart + i] = (i % 5) / 5;
    }
    for (const wake of [undefined, history, gust]) {
      for (const [i, s] of aero.stations.entries()) {
        s.speed = 7 + 7 * Math.sin(i);
        s.alpha = .35 * Math.cos(i);
        s.edgeAngle = s.gustAngle = wake === gust ? .1 * s.sign : 0;
        s.fold = i === 1 ? .4 : 0;
      }
      assert.ok(aero.solve(wake, wake && createWake()) < 1e-10);
      const expected = apply(aero.stations.map(s => s.force.circulation * (1 - s.fold)), modes);
      for (const [i, s] of aero.stations.entries()) close(s.wash, expected[i] * factor, 1e-9);
    }
  }
});
