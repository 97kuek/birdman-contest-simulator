import { RADIANS_PER_DEGREE as RAD } from '../domain/units.js';
import { byId } from './dom.js';

const DEAD_ZONE = 3;
const FULL_INPUT = 22;

// The vertical in device axes is independent of compass heading. Rotate it
// into display axes first so both landscape grips have the same controls.
export function screenTilt(beta, gamma, screenDegrees) {
  const pitch = beta * RAD, roll = gamma * RAD, angle = screenDegrees * RAD;
  const x = -Math.sin(roll) * Math.cos(pitch), y = Math.sin(pitch), z = Math.cos(roll) * Math.cos(pitch);
  const right = x * Math.cos(angle) - y * Math.sin(angle);
  const top = x * Math.sin(angle) + y * Math.cos(angle);
  // Use the entire horizontal projection. A roll while holding the phone
  // pitched up changes z but must not also pull the elevator.
  const longitudinal = Math.atan2(top, Math.hypot(right, z)) / RAD;
  return [longitudinal, Math.atan2(-right, Math.hypot(top, z)) / RAD];
}

export function tiltCommand(angle, neutral) {
  const delta = ((angle - neutral + 540) % 360) - 180;
  if (Math.abs(delta) <= DEAD_ZONE) return 0;
  return Math.sign(delta) * Math.min(1, (Math.abs(delta) - DEAD_ZONE) / (FULL_INPUT - DEAD_ZONE));
}

const preferenceKey = 'birdman.mobile-input.v1';
const sensorTimeout = 2500;

export function setupTiltControl(beforeChange) {
  const mobile = matchMedia('(any-pointer: coarse) and (max-width: 1000px)').matches;
  const api = window.DeviceOrientationEvent;
  const supported = Boolean(api && window.isSecureContext);
  const select = byId('input-mode');
  let last, neutral, angle, timer, session;
  const dock = byId('tilt-dock'), toggle = byId('tilt-toggle'), zero = byId('tilt-zero');
  let calibrated = false, preview, hintTimer;
  function hint(text, duration = 0) {
    clearTimeout(hintTimer);
    byId('tilt-hint').textContent = text;
    if (duration) hintTimer = setTimeout(() => hint(''),duration);
  }
  function refresh() {
    const active = select.value === 'tilt';
    toggle.setAttribute('aria-pressed',String(active));
    const label = active ? 'タッチに戻す' : 'ジャイロ';
    if (toggle.textContent !== label) toggle.textContent = label;
    zero.hidden = !(active && last);
    const origin = neutral ?? preview;
    const axis = i => origin && last ? tiltCommand(last[i],origin[i]) * 13 : 0;
    zero.style.setProperty('--tilt-x',axis(1)+'px');
    zero.style.setProperty('--tilt-y',axis(0)+'px');
  }
  const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;

  function notice(text) {
    byId('sensor-status').textContent = text;
    byId('input-notice').textContent = text;
    byId('input-notice').hidden = !text;
  }
  function remember(value) {
    try { localStorage.setItem(preferenceKey, value); } catch { /* Per-visit settings still work. */ }
  }
  function stop(message = '') {
    if (neutral) beforeChange?.();
    session = null;
    clearTimeout(timer);
    window.removeEventListener('deviceorientation', receive);
    last = null;
    end();
    select.value = 'touch';
    remember('touch');
    notice(message);
    hint(message,3500);
    refresh();
  }
  const suspended = () => document.hidden || byId('portrait-notice')?.open;
  function awaitSensor() {
    if (suspended()) return;
    clearTimeout(timer);
    timer = setTimeout(() => stop('傾きを検出できず、タッチ操縦に変更しました。'), sensorTimeout);
  }
  function receive(event) {
    if (suspended() || !Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;
    clearTimeout(timer);
    const nextAngle = screenAngle();
    const next = screenTilt(event.beta, event.gamma, nextAngle);
    if (nextAngle !== angle) {
      if (neutral) beforeChange?.();
      neutral = preview = null;
    }
    if (neutral && next.some((value, i) => tiltCommand(value, neutral[i]) !== tiltCommand(last[i], neutral[i])))
      beforeChange?.();
    angle = nextAngle;
    if (!last) {
      remember('tilt');
      hint(calibrated ? '水平を合わせました' : '発進時の持ち方が水平です',2800);
    }
    last = next;
    preview ??= last;
    if (calibrated && !neutral) calibrate();
    refresh();
    // A disconnected sensor must never leave a non-zero rudder held.
    if (neutral && last.some((v,i) => tiltCommand(v,neutral[i]))) awaitSensor();
  }
  function calibrate() {
    if (!mobile || select.value !== 'tilt') return;
    calibrated = true;
    if (last && angle === screenAngle()) {
      if (neutral) beforeChange?.();
      neutral = last;
      clearTimeout(timer);
      refresh();
      document.body.dataset.tilt = 'active';
    } else if (session?.listening) awaitSensor();
  }
  function end() {
    neutral = null;
    calibrated = false;
    delete document.body.dataset.tilt;
    preview = last;
    if (mobile) {
      if (session?.listening && last) clearTimeout(timer);
      refresh();
    }
  }
  async function enable() {
    if (!supported) return stop('この端末ではタッチで操縦します。');
    if (session) return;
    select.value = 'tilt';
    hint('センサーを確認中…');
    refresh();
    // A permission reply may arrive after the user has switched modes.
    const request = session = { listening: false };
    try {
      const allowed = !api.requestPermission || await api.requestPermission() === 'granted';
      if (request !== session) return;
      if (!allowed) return stop('傾き操作はオフです。タッチで操縦します。');
      request.listening = true;
      window.addEventListener('deviceorientation', receive);
      notice('');
      awaitSensor();
    } catch {
      if (request === session) stop('傾きを使えないため、タッチで操縦します。');
    }
  }
  if (mobile) {
    byId('mobile-input-settings').hidden = false;
    select.options[0].disabled = !supported;
    let saved;
    try { saved = localStorage.getItem(preferenceKey); } catch { /* Show the welcome for this visit. */ }
    if (!supported && saved === 'tilt') remember('touch');
    select.value = saved === 'tilt' && supported ? 'tilt' : 'touch';
    dock.hidden = !supported;
    refresh();
    toggle.onclick = () => {
      select.value = select.value === 'tilt' ? 'touch' : 'tilt';
      select.onchange();
    };
    zero.onclick = () => {
      preview = last;
      if (calibrated) calibrate();
      refresh();
      hint('水平を合わせました',1400);
    };
    select.onchange = () => {
      if (select.value === 'tilt') {
        calibrated = ['countdown', 'flight'].includes(document.body.dataset.stage);
        enable();
      } else stop();
    };
    function resetSample() {
      if (!session?.listening) return;
      if (neutral) beforeChange?.();
      last = neutral = preview = null;
      delete document.body.dataset.tilt;
      refresh();
      clearTimeout(timer);
      if (!document.hidden) awaitSensor();
    }
    document.addEventListener('visibilitychange', resetSample);
    document.addEventListener('portraitchange', resetSample);
    screen.orientation?.addEventListener('change', resetSample);
    window.addEventListener('orientationchange', resetSample);
  }
  return {
    get active() { return Boolean(neutral); },
    prepare() {
      if (mobile && select.value === 'tilt') {
        if (session && last) hint('発進時の持ち方が水平です',2800);
        enable();
      }
    },
    calibrate,
    end,
    value(axis) {
      return last && neutral && angle === screenAngle() ? tiltCommand(last[axis - 1], neutral[axis - 1]) : 0;
    },
  };
}
