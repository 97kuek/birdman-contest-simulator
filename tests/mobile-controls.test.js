import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindPilotControls } from '../src/presentation/pilot-controls.js';
import { bindPedalControls } from '../src/presentation/pedal-controls.js';

function fixture(t) {
  const elements = {};
  const element = id => elements[id] ??= Object.assign(new EventTarget(), {
    clientWidth: 360,
    setPointerCapture(pointerId) { this.captured = pointerId; },
    querySelectorAll: () => [],
  });
  const document = {
    body: { dataset: {} }, getElementById: element,
    querySelector: () => document.openMenu,
    elementFromPoint: () => document.hit,
  };
  for (const [key, value] of Object.entries({
    window: new EventTarget(), document, matchMedia: () => new EventTarget(),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const state = { heading: 0, launches: 0, flying: false };
  const controls = bindPilotControls({
    isFlying: () => state.flying, isAiming: () => !state.flying, view: () => 'pilot',
    readHeading: () => state.heading, setHeading: angle => { state.heading = angle; },
    confirmHeading: () => state.launches++, advanceToInputTime() {}, readTime: () => 0,
  });
  const canvas = element('canvas-host');
  function touch(type, x, y, time, id = 1, target = canvas) {
    const e = Object.assign(new Event(type), {
      pointerType: 'touch', pointerId: id, isPrimary: id === 1, clientX: x, clientY: y,
    });
    Object.defineProperty(e, 'timeStamp', { value: time });
    target.dispatchEvent(e);
  }
  return { state, controls, element, canvas, touch };
}

test('発進案内の上から横スワイプしても向きだけ変わり、次のタップで発進する', t => {
  const { state, touch, canvas, element } = fixture(t);
  touch('pointerdown', 50, 10, 0, 1, element('confirm-heading'));
  assert.equal(canvas.captured, 1);
  touch('pointermove', 140, 15, 150);
  touch('pointerup', 140, 15, 250);
  assert.equal(state.heading, 15);
  assert.equal(state.launches, 0);
  touch('pointerdown', 50, 10, 300);
  touch('pointerup', 52, 11, 400);
  assert.equal(state.launches, 1);
});

test('長押し、縦移動、同時タッチ、キャンセル、メニューを閉じるタップでは発進しない', t => {
  const { state, touch } = fixture(t);
  touch('pointerdown', 10, 10, 0);
  touch('pointerup', 10, 10, 700);
  touch('pointerdown', 10, 10, 800);
  touch('pointermove', 15, 40, 850);
  touch('pointerup', 10, 10, 900);
  touch('pointerdown', 10, 10, 950);
  touch('pointerdown', 50, 10, 960, 2);
  touch('pointerup', 10, 10, 990);
  touch('pointerup', 50, 10, 995, 2);
  touch('pointerdown', 10, 10, 1000);
  touch('pointercancel', 10, 10, 1050);
  document.openMenu = true;
  touch('pointerdown', 10, 10, 1100);
  document.openMenu = false;
  touch('pointerup', 10, 10, 1200);
  assert.equal(state.heading, 0);
  assert.equal(state.launches, 0);
});

test('体重移動とラダーを保持したまま別の指でペダルを変え、範囲外の指離しは無視する', t => {
  const { state, controls, element } = fixture(t);
  state.flying = true;
  const pads = element('touch-controls');
  for (const [id, command] of [[1, -1], [2, 2]]) {
    const axis = {};
    const button = { dataset: { command }, closest: () => axis };
    pads.onpointerdown({ target: { closest: () => button }, pointerId: id, button: 0, preventDefault() {} });
  }
  const buttons = [0, 203, 300].map(watts => ({
    dataset: { watts }, style: { setProperty() {} }, setAttribute() {}, getAttribute() {}, contains(target) { return target === this; },
  }));
  const panel = element('pedal-controls');
  panel.querySelectorAll = () => buttons;
  panel.querySelector = () => buttons[1];
  let changes = 0;
  const pedals = bindPedalControls(() => changes++);
  pedals.setActive(true);
  assert.equal(pedals.watts, 203);
  const finger = { pointerType: 'touch', isPrimary: false };
  document.hit = buttons[2];
  buttons[2].onpointerup(finger);
  buttons[0].onpointerup(finger);
  buttons[0].onclick(finger);
  assert.equal(pedals.watts, 300);
  assert.equal(changes, 1);
  pedals.update(0);
  assert.equal(pedals.watts,203);
  assert.equal(buttons[2].disabled,true);
  pedals.update(2);
  assert.equal(buttons[2].disabled,false);
  assert.deepEqual([controls.pilotInput(), controls.pilotInput(2)], [-1, 1]);
  window.dispatchEvent(new Event('blur'));
  assert.deepEqual([controls.pilotInput(), controls.pilotInput(2)], [0, 0]);
  buttons[0].onclick({ detail: 0 });
  assert.equal(pedals.watts, 0);
});
