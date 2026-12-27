import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { compareScreenshots } from './compare.js';

function screenshot(changed = 0, width = 100) {
  const png = new PNG({width, height: 10});
  png.data.fill(255);
  for (let i = 0; i < changed; i++) png.data.fill(0, i*4, i*4+3);
  return PNG.sync.write(png);
}

test('同じ画像なら差分を書き出さない', () => {
  const result = compareScreenshots(screenshot(), screenshot());
  assert.equal(result.pass, true);
  assert.equal(result.diff, null);
});

test('差分が0.1%を超えると失敗し、変更箇所を赤く示す', () => {
  assert.equal(compareScreenshots(screenshot(), screenshot(1)).pass, true);
  const result = compareScreenshots(screenshot(), screenshot(2));
  assert.equal(result.pass, false);
  assert.deepEqual([...PNG.sync.read(result.diff).data.subarray(0,4)], [255,0,0,255]);
});

test('縦横の寸法が異なる場合は比較を打ち切る', () => {
  const result = compareScreenshots(screenshot(), screenshot(0, 101));
  assert.equal(result.pass, false);
  assert.equal(result.message, '100×10 → 101×10');
});
