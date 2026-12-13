import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gustTrial, vibrationModel } from '../src/domain/ren-vibration.js';
import { torsionResponse } from '../src/domain/ren-torsion.js';

const trial = { speed: 7.2, rigidity: 2000, offset: .1 };
const close = (a, b, tolerance = 1e-10) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);

test('Stationary wing has no drift, gust starts at zero lift and couples curvature and twist', () => {
  const { size, derivative, mass } = vibrationModel(trial);
  const state = new Float64Array(size), out = state.slice();
  derivative(state, out);
  assert.ok(out.every(v => v === 0));
  derivative(state, out, .02);
  assert.ok(out.some(v => v > 0));
  assert.ok(out.slice(0, 12).every(v => v === 0));
  state[0] = .01;
  derivative(state, out);
  assert.ok(out[3] < 0 && out[4] !== 0);
  for (let j = 1; j < 3; j++) {
    close(mass[0][j], mass[j][0]);
    close(mass[j].reduce((m, value, i) => m + value * out[i+3], 0), 0);
  }
});

// Drive with a constant tiny incidence until equilibrium. Explicit midpoint
// integration here is independent of the trial's Runge-Kutta method.
test('Steady gust approaches the independent nonlinear static torsion solution at small amplitude', () => {
  const input = 1e-6;
  for (const speed of [5, 7.2, 8.5]) {
    const params = { ...trial, speed };
    const { size, derivative } = vibrationModel(params);
    const x = new Float64Array(size), y = x.slice(), rate = x.slice();
    const wind = speed * input, dt = 1 / 120;
    for (let step = 0; step < 120 / dt; step++) {
      derivative(x, rate, wind);
      for (let i = 0; i < size; i++) y[i] = x[i] + rate[i] * dt / 2;
      derivative(y, rate, wind);
      for (let i = 0; i < size; i++) x[i] += rate[i] * dt;
    }
    const steady = torsionResponse({ ...params, input });
    close(x[1] - x[2], steady.leftTip, 1e-12);
    close(x[7] - x[8], steady.rightTip, 1e-12);
    close(x[3], 0, 1e-12);
  }
});

test('Port and starboard gusts mirror each other and converge at smaller time steps', () => {
  const left = gustTrial(trial), right = gustTrial(trial, { left: 0, right: .02 });
  const fine = gustTrial(trial, { hz: 480 });
  assert.ok(!left.truncated && !right.truncated && !fine.truncated);
  for (const [i, s] of left.samples.entries()) for (const key of ['Bend', 'Twist']) {
    close(s['left'+key], right.samples[i]['right'+key]);
    close(s['right'+key], right.samples[i]['left'+key]);
    close(s['left'+key], fine.samples[2*i]['left'+key], 1e-8);
  }
  const peak = Math.max(...left.samples.map(s => s.leftBend));
  assert.ok(peak > .017 && peak < .018);
  assert.ok(left.samples.at(-1).leftBend < peak / 5);
});

test('Stiffer wings twist less and large departures terminate the linear experiment', () => {
  const peak = rigidity => Math.max(...gustTrial({ ...trial, rigidity }).samples.map(s => s.leftTwist));
  assert.ok(peak(4000) < peak(2000));
  assert.ok(gustTrial({ ...trial, speed: 16, rigidity: 500 }).truncated);
  assert.throws(() => vibrationModel({ ...trial, radius: 0 }), RangeError);
  assert.throws(() => vibrationModel({ ...trial, damping: -.1 }), RangeError);
  assert.throws(() => gustTrial(trial, { hz: 0 }), RangeError);
});
