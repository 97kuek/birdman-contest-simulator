import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindLaunchButton } from '../src/presentation/launch-button.js';

function setup() {
  const button = {dataset:{}}, requests = [], errors = [];
  let launches = 0;
  const select = bindLaunchButton(button, () => {
    const request = Promise.withResolvers();
    requests.push(request);
    return request.promise;
  }, () => launches++, error => errors.push(error));
  return { button, select, requests, errors, get launches() { return launches; } };
}

test('湖岸が先に届いても、機体の準備と切り替え中には発進できない', async () => {
  const { button, requests, select } = setup();
  requests[0].resolve();
  await requests[0].promise;
  assert.equal(button.disabled, true);
  select();
  assert.equal(button.disabled, false);
  select('聯');
  assert.equal(button.textContent, '聯を準備中');
  assert.equal(button.disabled, true);
  select();
  assert.equal(button.disabled, false);
});

test('湖岸読み込み中はクリックしても発進せず、機体の準備も待つ', async () => {
  const game = setup();
  const { button, requests, select } = game;
  select();
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, '湖岸を準備中');
  button.onclick();
  assert.equal(game.launches, 0);
  assert.equal(button.disabled, true);
  select('聯');
  assert.equal(button.textContent, '聯を準備中');
  requests[0].resolve();
  await requests[0].promise;
  assert.equal(button.disabled, true);
  select();
  assert.equal(button.textContent, 'スタート');
  assert.equal(button.dataset.ready, 'true');
  button.onclick();
  assert.equal(game.launches, 1);
});

test('湖岸の失敗後、再読込のクリックでは飛行を開始しない', async () => {
  const game = setup();
  const { button, requests, select, errors } = game;
  select();
  const error = new Error('offline');
  requests[0].reject(error);
  await requests[0].promise.catch(() => {});
  assert.deepEqual(errors, [error]);
  assert.equal(button.textContent, '湖岸を再読み込み');
  assert.equal(button.dataset.ready, 'false');
  assert.equal(button.disabled, false);
  const retry = button.onclick();
  assert.equal(button.disabled, true);
  requests[1].resolve();
  await retry;
  assert.equal(game.launches, 0);
  assert.equal(button.textContent, 'スタート');
  assert.equal(button.disabled, false);
});
