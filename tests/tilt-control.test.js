import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenTilt, setupTiltControl, tiltCommand } from '../src/presentation/tilt-control.js';

test('持ち方を中立とし、手ぶれ・連続入力・最大舵角を扱う', () => {
  const [pitch, roll] = screenTilt(40, 0, 0);
  assert.equal(tiltCommand(pitch, pitch), 0);
  assert.equal(tiltCommand(pitch - 2, pitch), 0);
  assert.equal(tiltCommand(screenTilt(28, 0, 0)[0], pitch).toFixed(2), '-0.47');
  assert.equal(tiltCommand(screenTilt(72, 0, 0)[0], pitch), 1);
  assert.ok(tiltCommand(screenTilt(40, 12, 0)[1], roll) > 0);
  assert.equal(tiltCommand(-179, 179), 0);
});

test('縦・左右の横持ち・上下逆でも、画面右端を下げれば右ラダーになる', () => {
  for (const [angle, beta, gamma] of [[0,0,12],[90,12,0],[270,-12,0],[180,0,-12]]) {
    const [pitch, roll] = screenTilt(beta, gamma, angle);
    assert.ok(Math.abs(pitch) < 1e-9);
    assert.ok(Math.abs(roll - 12) < 1e-9);
  }
});

function mobileControls(t, saved, permission, beforeChange) {
  const elements = {
    'input-mode': { options: [{}] },
    'mobile-input-settings': {}, 'input-notice': {}, 'sensor-status': {},
    'tilt-dock': {}, 'tilt-toggle': { setAttribute() {} }, 'tilt-hint': {},
    'tilt-zero': { style: { setProperty() {} } },
  };
  const window = Object.assign(new EventTarget(), {
    DeviceOrientationEvent: { requestPermission: permission }, isSecureContext: true,
  });
  const document = Object.assign(new EventTarget(), {
    body: { dataset: {} }, getElementById: id => elements[id],
  });
  const preference = { getItem: () => saved, setItem: (_, value) => { saved = value; } };
  for (const [key, value] of Object.entries({
    window, document, localStorage: preference, screen: {}, matchMedia: () => ({ matches: true }),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const control = setupTiltControl(beforeChange);
  return {
    control, elements, mode: elements['input-mode'], accept() { elements['input-mode'].value = 'tilt'; elements['input-mode'].onchange(); },
    saved: () => saved,
    sample(beta, gamma) { window.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta, gamma })); },
  };
}

test('初回はセンサーの許可を求めずタッチで始める', t => {
  let requests = 0;
  const mobile = mobileControls(t, null, () => { requests++; });
  assert.equal(mobile.mode.value, 'touch');
  mobile.control.prepare();
  assert.equal(requests, 0);
  assert.equal(mobile.saved(), null);
});

test('初回の傾き設定は許可と有効な計測値がそろってから保存する', async t => {
  const mobile = mobileControls(t, null, async () => 'granted');
  mobile.accept();
  assert.equal(mobile.saved(), null);
  await Promise.resolve();
  mobile.sample(null, 0);
  assert.equal(mobile.saved(), null);
  mobile.sample(30, 0);
  assert.equal(mobile.saved(), 'tilt');
  assert.equal(mobile.control.active, false);
  mobile.control.calibrate();
  assert.equal(mobile.control.active, true);
  mobile.mode.value = 'touch';
  mobile.mode.onchange();
  assert.equal(mobile.control.active, false);
  assert.equal(mobile.saved(), 'touch');
});

test('保存済みの傾き設定でも許可を拒否されたらタッチを保存する', async t => {
  const mobile = mobileControls(t, 'tilt', async () => 'denied');
  mobile.control.prepare();
  await Promise.resolve();
  assert.equal(mobile.mode.value, 'touch');
  assert.equal(mobile.saved(), 'touch');
});

test('設定画面から傾きを選んで計測がタイムアウトしたらタッチを保持する', async t => {
  const mobile = mobileControls(t, 'touch', async () => 'granted');
  mobile.mode.value = 'tilt';
  mobile.mode.onchange();
  assert.equal(mobile.saved(), 'touch');
  await Promise.resolve();
  t.mock.timers.tick(2500);
  mobile.sample(20, 0);
  assert.equal(mobile.mode.value, 'touch');
  assert.equal(mobile.saved(), 'touch');
});

test('描画を挟まない傾け戻しでも変更前の操舵を処理し、中立の揺れは計算を増やさない', async t => {
  const commands = [];
  const mobile = mobileControls(t, 'tilt', async () => 'granted', () => {
    commands.push([mobile.control.value(1), mobile.control.value(2)]);
  });
  mobile.control.prepare();
  await Promise.resolve();
  mobile.sample(0, 0);
  mobile.control.calibrate();
  mobile.sample(1, 2);
  mobile.sample(0, -24);
  mobile.sample(0, -26);
  mobile.sample(23, 0);
  mobile.sample(0, 0);
  mobile.control.end();
  mobile.sample(0, 30);
  assert.deepEqual(commands, [[0, 0], [0, -1], [1, 0]]);
});

test('起こして持ったまま左右に傾けても機首に入力しない', () => {
  const neutral = screenTilt(39,0,0);
  for (const gamma of [-29,29]) {
    const [pitch,bank] = screenTilt(39,gamma,0);
    assert.equal(tiltCommand(pitch,neutral[0]),0);
    assert.equal(tiltCommand(bank,neutral[1]),Math.sign(gamma));
  }
});

test('飛行中に水平を取り直し、回転後は新しい向きで中立にする', async t => {
  const m = mobileControls(t,'touch',async () => 'granted');
  document.body.dataset.stage = 'flight';
  m.elements['tilt-toggle'].onclick();
  await Promise.resolve();
  m.sample(35,0);
  m.sample(35,19);
  assert.ok(m.control.value(2) > .5);
  m.elements['tilt-zero'].onclick();
  assert.equal(m.control.value(2),0);
  screen.orientation = { angle:90 };
  window.dispatchEvent(new Event('orientationchange'));
  assert.equal(document.body.dataset.tilt,undefined);
  m.sample(0,-35);
  assert.equal(m.control.active,true);
  assert.equal(m.control.value(1),0);
  m.sample(12,-35);
  assert.ok(m.control.value(2)>0);
  t.mock.timers.tick(2500);
  assert.equal(m.control.active,false);
  assert.equal(m.mode.value,'touch');
  assert.equal(m.control.value(2),0);
});

test('許可ダイアログを待つ間にタッチへ戻ってもジャイロを再開しない', async t => {
  let allow;
  const m = mobileControls(t,'touch',() => new Promise(resolve => { allow = resolve; }));
  m.elements['tilt-toggle'].onclick();
  m.elements['tilt-toggle'].onclick();
  allow('granted');
  await Promise.resolve();
  m.sample(20,12);
  m.control.calibrate();
  assert.equal(m.control.active,false);
  assert.equal(m.saved(),'touch');
});

test('横向きの一時停止中はジャイロを切らず、縦向き復帰後の姿勢を中立にする', async t => {
  const m = mobileControls(t, 'touch', async () => 'granted');
  const notice = m.elements['portrait-notice'] = {open:false};
  document.body.dataset.stage = 'flight';
  m.elements['tilt-toggle'].onclick();
  await Promise.resolve();
  m.sample(36,0);
  m.sample(36,20);
  assert.ok(m.control.value(2) > .4);
  notice.open = true;
  document.dispatchEvent(new Event('portraitchange'));
  m.sample(0,88);
  t.mock.timers.tick(8000);
  assert.equal(m.control.value(2),0);
  assert.equal(m.mode.value,'tilt');
  notice.open = false;
  document.dispatchEvent(new Event('portraitchange'));
  m.sample(44,6);
  assert.ok(m.control.active);
  assert.equal(m.control.value(1),0);
  assert.equal(m.control.value(2),0);
});
