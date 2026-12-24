import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRaceCommentary } from '../src/application/race-commentary.js';

test('通常の離台・引き起こし・旋回では実況を出さず、節目は一度だけ伝える', () => {
  const calls = createRaceCommentary();
  assert.equal(calls.airborne({ t: 0, distance: 0 }), undefined);
  assert.equal(calls.airborne({ t: 4, distance: 42, pitch: .1, bank: .3, verticalSpeed: .4 }), undefined);
  assert.equal(calls.airborne({ t: 10, distance: 101 }), '100 m 通過');
  assert.equal(calls.airborne({ t: 11, distance: 112 }), undefined);
});

test('岸の警告と復帰を優先し、通り過ぎた節目は後から出さない', () => {
  const calls = createRaceCommentary();
  const tick = (t, risk) => calls.airborne({ t, distance: 405 }, risk);
  assert.match(tick(10, true), /岸/);
  assert.equal(tick(10.5, false), undefined);
  assert.equal(tick(10.9, true), undefined);
  assert.match(tick(12, false), /戻りました/);
  assert.equal(tick(17, false), undefined);
  assert.match(tick(18, true), /岸/);
});
