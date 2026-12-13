import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { advanceControls } from '../src/domain/control-travel.js';

const ren = aircraftProfile('ren');
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-11, x + ' vs ' + y);

test('聯の舵が中立をまたぐとき、荷重には時間平均、表示には終端角を使う', () => {
  const current = { elevatorDeg: -1.8, rudderDeg: 7.5 }, mean = {};
  advanceControls(current, current, 1, -1, .1, ren, undefined, 0, mean);
  // The first 50 ms return both surfaces to neutral. The remaining
  // 50 ms move them in the opposite direction at half the return rate.
  near(current.elevatorDeg, .9);
  near(current.rudderDeg, -3.75);
  near(mean.elevatorDeg, -.225);
  near(mean.rudderDeg, .9375);
});

test('同じ物理刻みで押して戻した舵は終端角がゼロでも空力に寄与する', () => {
  const edge = { start: .001, end: .005, direction: 1 };
  const log = { inputs: [edge], turnInputs: [{ ...edge, direction: -1 }] };
  const mean = {}, end = {};
  advanceControls({}, end, 0, 0, 1/120, ren, log, 0, mean);
  assert.deepEqual(end, { elevatorDeg: 0, rudderDeg: 0 });
  // Each pulse is triangular, with 4 ms press and 2 ms return.
  near(mean.elevatorDeg, .072 * .003 * 120);
  near(mean.rudderDeg, -.3 * .003 * 120);
});
