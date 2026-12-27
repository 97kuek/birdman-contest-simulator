import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { bindPilotControls } from '../src/presentation/pilot-controls.js';
import { trialPace } from '../src/domain/ren-practice.js';
import { bindPedalControls } from '../src/presentation/pedal-controls.js';
import { setupReplay } from '../src/presentation/replay.js';
import { createFlightClock } from '../src/application/flight-clock.js';

function fixture(t) {
  const elements = {};
  const element = id => elements[id] ??= Object.assign(new EventTarget(), {
    clientWidth: 360, style: { setProperty() {} },
    setPointerCapture(pointerId) { this.captured = pointerId; },
    querySelectorAll: () => [],
  });
  const document = Object.assign(new EventTarget(), {
    body: { dataset: {}, toggleAttribute() {} }, getElementById: element, querySelectorAll: () => [],
    querySelector: () => document.openMenu,
    elementFromPoint: () => document.hit,
  });
  for (const [key, value] of Object.entries({
    window: new EventTarget(), document, matchMedia: () => new EventTarget(),
    localStorage: { getItem: () => null }, MutationObserver: class { observe() {} },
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

test('方向調整中にメニューを閉じるとSpaceで発進でき、Tabで戻ったボタンのSpaceは奪わない', async t => {
  const { state, element } = fixture(t);
  const css = registerHooks({
    load(url, context, next) {
      if (url.endsWith('.css')) return { format:'module', source:'', shortCircuit:true };
      return next(url, context);
    },
  });
  t.after(() => css.deregister());
  const { setupViewerShell } = await import('../src/presentation/viewer-shell.js');
  element('viewer').closest = () => null;
  const toggle = element('camera-hud-toggle'), confirm = element('confirm-heading');
  toggle.parentElement = new EventTarget();
  toggle.getAttribute = key => toggle[key];
  toggle.setAttribute = (key, value) => { toggle[key] = value; };
  for (const button of [toggle, confirm]) button.focus = () => { document.activeElement = button; };
  document.body.dataset.stage = 'align';
  setupViewerShell();
  window.closest = selector => selector === 'button:not(#confirm-heading)' && document.activeElement !== confirm;
  const space = () => window.dispatchEvent(Object.assign(new Event('keydown', { cancelable:true }), { code:'Space', key:' ' }));
  toggle.focus();
  toggle.onclick();
  toggle.onclick();
  assert.equal(document.activeElement, confirm);
  assert.equal(space(), false);
  assert.equal(state.launches, 1);
  toggle.focus();
  assert.equal(space(), true);
  assert.equal(state.launches, 1);
  const left = element('direction-left');
  document.activeElement = left;
  assert.equal(space(), true);
  left.onclick({ detail:0 });
  assert.equal(state.heading, -.1);
  assert.equal(state.launches, 1);
  toggle.onclick();
  document.dispatchEvent(Object.assign(new Event('keydown'), {key:'Escape'}));
  assert.equal(document.activeElement, confirm);
  document.body.dataset.stage = 'flight';
  toggle.click = toggle.onclick;
  const help = () => document.dispatchEvent(Object.assign(new Event('keydown'),{code:'KeyH'}));
  const slider=element('heading-slider');
  slider.closest=selector=>selector.split(',').includes('input') ? slider : null;
  document.closest=slider.closest;
  element('flight-help').hidden = false;
  help();
  assert.equal(toggle['aria-expanded'],'true');
  help();
  assert.equal(toggle['aria-expanded'],'false');
  element('flight-help').hidden = true;
  help();
  assert.equal(toggle['aria-expanded'],'false');
  toggle.onclick();
  document.dispatchEvent(Object.assign(new Event('keydown'), {key:'Escape'}));
  assert.equal(document.activeElement, toggle);
});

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

function pedalPanel(element) {
  const buttons = ['rest','cruise','sprint'].map((pedal, i) => ({
    dataset: { pedal }, style: { setProperty() {} }, setAttribute() {}, getAttribute() {return String(i+1);}, contains(target) { return target === this; },
  }));
  const panel = element('pedal-controls');
  panel.dataset={};
  panel.querySelectorAll = () => buttons;
  const meter=Object.assign(element('sprint-meter'),{dataset:{},setAttribute(k,v){this[k]=v;}});
  meter.style.setProperty=(k,v)=>{meter.style[k]=v;};
  return { buttons, meter };
}

test('メニューで停止中はキーと指を離す操作でペダルが切り替わらず、再開後は操作できる', t => {
  const { element } = fixture(t);
  const { buttons } = pedalPanel(element);
  const clock = createFlightClock(() => 0);
  let changes = 0;
  const pedals = bindPedalControls(() => changes++, () => !clock.paused);
  pedals.setActive(true);
  const sprint = () => window.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}), { key:'3' }));
  clock.setPaused(true);
  assert.equal(sprint(), true);
  document.hit = buttons[2];
  buttons[2].onpointerup({pointerType:'touch'});
  buttons[0].onclick({detail:0});
  assert.equal(changes, 0);
  assert.equal(pedals.wattsFor('ren'), undefined);
  clock.setPaused(false);
  assert.equal(sprint(), false);
  assert.equal(changes, 1);
  assert.equal(pedals.wattsFor('ren'), trialPace('ren').sprint);
});

test('メニューで停止中はリプレイの再生状態と位置を保ち、再開後はシークできる', t => {
  const { element } = fixture(t);
  const clock = createFlightClock(() => 0);
  for (const id of ['replay-play','replay-seek','replay-speed','replay-analysis','chart-note','replay-moment','replay-gates']) {
    Object.assign(element(id), {
      dataset:{}, style:{ removeProperty() {} }, setAttribute() {}, removeAttribute() {},
      focus() {}, replaceChildren() {}, click() { this.onclick(); },
    });
  }
  const replay = setupReplay({ canControl: () => !clock.paused, readTime:clock.now, showPose() {} });
  replay.open({ number:1, run:{ aircraftId:'ren', duration:1, samples:[{ t:0, courseId:'tt200' },{ t:1 }] } });
  // Keyboard focus is on the replay range, not the heading slider.
  window.closest = selector => selector.includes('input:not(#heading-slider)');
  const key = (key, code=key) => window.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}), { key, code }));
  clock.setPaused(true);
  assert.equal(key('ArrowRight'), true);
  assert.equal(key(' ', 'Space'), true);
  const slider = element('replay-seek');
  slider.value = '0.8';
  slider.oninput();
  assert.equal(slider.value, '0');
  assert.equal(replay.time, 0);
  assert.equal(replay.playing, true);
  clock.setPaused(false);
  assert.equal(key('ArrowRight'), false);
  assert.equal(replay.time, 1);
  assert.equal(replay.playing, false);
  assert.equal(key(' ', 'Space'), false);
  assert.equal(replay.playing, true);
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
  const { buttons, meter } = pedalPanel(element);
  let changes = 0;
  const pedals = bindPedalControls(() => changes++, () => true);
  pedals.setActive(true);
  assert.equal(pedals.wattsFor('ren'), undefined);
  const finger = { pointerType: 'touch', isPrimary: false };
  document.hit = buttons[2];
  buttons[2].onpointerup(finger);
  buttons[0].onpointerup(finger);
  buttons[0].onclick(finger);
  assert.equal(pedals.wattsFor('ren'), trialPace('ren').sprint);
  assert.equal(changes, 1);
  buttons[2].onpointerup({pointerType:'touch',isPrimary:true});
  assert.equal(pedals.wattsFor('nagoya'),trialPace('nagoya').sprint);
  document.hit = buttons[1];
  buttons[1].onpointerup(finger);
  buttons[1].onclick({pointerType:'touch',isPrimary:false});
  assert.equal(pedals.wattsFor('ren'),undefined);
  buttons[2].onclick({detail:0});
  assert.equal(pedals.wattsFor('ren'), trialPace('ren').sprint);
  pedals.update(.75);
  assert.equal(element('sprint-left').textContent,'加速 あと23秒');
  buttons[1].onclick({detail:0});
  pedals.update(.75);
  assert.equal(element('sprint-left').textContent,'スタミナ　75%');
  assert.equal(pedals.update(0,true),'empty');
  pedals.update(.15,true);
  assert.equal(meter.style['--charge'],.15);
  assert.equal(meter.style['--restart'],'20%');
  assert.equal(meter['aria-valuenow'],'15');
  assert.match(meter['aria-valuetext'],/15%.*20%/);
  assert.equal(element('sprint-left').textContent,'回復中');
  assert.ok(buttons.every(b=>b.disabled));
  assert.equal(buttons[2].disabled,true);
  assert.equal(pedals.update(.20),'recharged');
  assert.equal(meter.style['--charge'],.20);
  pedals.update(0,true);
  assert.equal(pedals.wattsFor('ren'),undefined);
  assert.equal(buttons[2].disabled,true);
  pedals.update(2);
  assert.equal(buttons[2].disabled,false);
  assert.deepEqual([controls.pilotInput(), controls.pilotInput(2)], [-1, 1]);
  window.dispatchEvent(new Event('blur'));
  assert.deepEqual([controls.pilotInput(), controls.pilotInput(2)], [0, 0]);
  buttons[0].onclick({ detail: 0 });
  assert.equal(pedals.wattsFor('ren'), trialPace('ren').rest);
});

test('操縦席で斜めにドラッグし、中断すると方向表示と両軸の入力が消える', t => {
  const { state, controls, touch, element } = fixture(t);
  state.flying = true;
  const stick = element('drag-stick');
  touch('pointerdown',100,150,0);
  assert.equal(stick.hidden,false);
  touch('pointermove',105,142,14);
  assert.deepEqual([controls.pilotInput(),controls.pilotInput(2)],[0,0]);
  touch('pointermove',130,120,25);
  const half = controls.pilotInput(2);
  assert.ok(half > .3 && half < .5);
  assert.equal(controls.pilotInput(),-half);
  touch('pointermove',130,136,30);
  assert.ok(controls.pilotInput() < 0 && controls.pilotInput() > -.1);
  assert.equal(controls.pilotInput(2),half);
  touch('pointermove',156,94,35);
  assert.deepEqual([controls.pilotInput(),controls.pilotInput(2)],[-1,1]);
  controls.releaseInput();
  assert.equal(stick.hidden,true);
  touch('pointermove',75,120,45);
  assert.deepEqual([controls.pilotInput(),controls.pilotInput(2)],[0,0]);
});
