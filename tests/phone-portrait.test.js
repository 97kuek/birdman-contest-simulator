import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlightClock } from '../src/application/flight-clock.js';
import { isLandscape, setupPhonePortrait } from '../src/presentation/phone-portrait.js';

test('縦持ちのキーボード表示を横向きと誤認せず、旧端末では角度か画面比率を使う', () => {
  assert.equal(isLandscape('portrait-primary', undefined, true), false);
  assert.equal(isLandscape('landscape-secondary', 0, false), true);
  assert.equal(isLandscape(undefined, -90, false), true);
  assert.equal(isLandscape(undefined, 0, true), false);
  assert.equal(isLandscape(undefined, undefined, true), true);
});

function phoneScreen(t, orientation) {
  const settings = {
    open: false,
    matches() { return this.open; },
    showPopover() { this.open = true; },
  };
  const notice = Object.assign(new EventTarget(), {
    open: false,
    showModal() { settings.open = false; this.open = true; },
    close() { this.open = false; },
  });
  const page = Object.assign(new EventTarget(), { getElementById: () => settings });
  const wide = Object.assign(new EventTarget(), {matches: true});
  for (const [name, value] of Object.entries({
    window: new EventTarget(), document: page, screen: { orientation }, matchMedia: () => wide,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  let now = 0;
  const clock = createFlightClock(() => now);
  page.addEventListener('portraitchange', () => clock.setPaused(notice.open || settings.open));
  setupPhonePortrait(notice);
  return { settings, notice, clock, wide, advance(ms) { now += ms; } };
}

test('固定非対応の横画面起動と飛行中の回転で停止し、縦に戻すと同じ時刻から続ける', t => {
  const { notice, clock, wide, advance } = phoneScreen(t);
  assert.ok(notice.open && clock.paused);
  assert.equal(notice.dispatchEvent(new Event('cancel', {cancelable:true})), false);
  const rotate = value => { wide.matches = value; wide.dispatchEvent(new Event('change')); };
  advance(3000);
  rotate(false);
  advance(480);
  rotate(true);
  advance(12000);
  rotate(false);
  assert.equal(clock.now(), 480);
  assert.ok(!notice.open && !clock.paused);
  advance(20);
  assert.equal(clock.now(), 500);
});

test('固定を拒否されたときは案内を出し、全画面では再度固定して設定の一時停止に戻す', async t => {
  const requests = [];
  const orientation = Object.assign(new EventTarget(), {
    type: 'portrait-primary',
    async lock(mode) {
      requests.push(mode);
      if (!document.fullscreenElement) throw new Error('fullscreen required');
      this.type = 'portrait-primary';
    },
  });
  const { notice, settings, clock } = phoneScreen(t, orientation);
  await Promise.resolve();
  settings.open = true;
  orientation.type = 'landscape-primary';
  orientation.dispatchEvent(new Event('change'));
  assert.ok(notice.open && !settings.open);
  document.fullscreenElement = {};
  document.dispatchEvent(new Event('fullscreenchange'));
  await Promise.resolve();
  assert.deepEqual(requests, ['portrait-primary','portrait-primary']);
  assert.ok(!notice.open && settings.open && clock.paused);
});
