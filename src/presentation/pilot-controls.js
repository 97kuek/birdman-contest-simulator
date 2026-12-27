import { MAX_LAUNCH_HEADING_DEGREES } from '../domain/launch.js';
import { setupTiltControl } from './tilt-control.js';
import { byId as $ } from './dom.js';

const TAP_HEADING_DEGREES = 0.1;
const FINE_TURN_DEG_PER_SECOND = 3;
const FAST_TURN_DEG_PER_SECOND = 15;
const ACCELERATE_SECONDS = 0.75;
// Independent axes let the pilot hold a bank while easing off the pitch.
// A short thumb drag is a trim input, not an immediate full deflection.
export function stickAxis(pixels) {
  const travel = Math.min(1, Math.max(0, (Math.abs(pixels) - 9) / 38));
  return travel ? Math.sign(pixels) * travel * (.42 + .58 * travel) : 0;
}
const MAX_TAP_MS = 500;

// Only drags snap. The arrow keys and buttons retain 0.1° precision.
export function snapHeading(angle) {
  return Math.abs(angle) < 1 ? 0 : angle;
}

// Integrate the angular speed from the start of a press so frame timing and
// the operating system's key-repeat rate cannot change the selected angle.
export function createHeadingInput(readHeading, setHeading) {
  let press;
  function advance(now, minimumTravel = 0) {
    if (!press) return;
    const seconds = Math.max(0, (now - press.started) / 1000);
    const ramp = Math.min(seconds, ACCELERATE_SECONDS);
    const acceleration = (FAST_TURN_DEG_PER_SECOND - FINE_TURN_DEG_PER_SECOND) / ACCELERATE_SECONDS;
    const travel = FINE_TURN_DEG_PER_SECOND * ramp + 0.5 * acceleration * ramp ** 2
      + FAST_TURN_DEG_PER_SECOND * (seconds - ramp);
    setHeading(press.startAngle + press.direction * Math.max(minimumTravel, travel));
  }
  return {
    advance,
    begin(source, direction, now) {
      if (press?.source === source) return;
      advance(now);
      press = { source, direction, started: now, startAngle: readHeading() };
    },
    end(source, now, tapped) {
      if (press?.source !== source) return;
      advance(now, tapped ? TAP_HEADING_DEGREES : 0);
      press = null;
    },
    cancel() { press = null; },
  };
}

function onPointerEnd(element, release) {
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    element.addEventListener(event, release);
}

export function bindPilotControls({
  isFlying,
  isAiming,
  view,
  readHeading,
  setHeading,
  confirmHeading,
  advanceToInputTime, advanceToTiltTime, readTime,
}) {
  const tilt = setupTiltControl(() => { if (isFlying()) advanceToTiltTime(); });
  const held = new Map();
  const padPointers = new Map();
  const pads = $('touch-controls');
  const padButtons = pads.querySelectorAll('[data-command]');
  const stick = $('drag-stick');
  function moveStick(dx, dy) {
    const scale = Math.min(1, 34 / Math.max(1, Math.hypot(dx,dy)));
    stick.style.setProperty('--dx', dx*scale+'px');
    stick.style.setProperty('--dy', dy*scale+'px');
  }
  let touch = null;
  function pilotInput(axis = 1) {
    let command;
    for (const value of held.values()) {
      if (Math.abs(value) !== axis) continue;
      if (command && command !== value) return 0;
      command = value;
    }
    if (command) return Math.sign(command);
    return touch ? (axis === 1 ? touch.pitch : touch.turn) : tilt.value(axis);
  }
  function showInput() {
    for (const button of padButtons) {
      const command = Number(button.dataset.command);
      button.toggleAttribute('data-engaged', pilotInput(Math.abs(command)) === Math.sign(command));
    }
  }
  function clearInput() {
    held.clear();
    padPointers.clear();
    stick.hidden = true;
    touch = null;
    showInput();
  }
  function setInput(source, value) {
    if (!isFlying() || (held.get(source) ?? 0) === value) return;
    // Integrate to the event time using the previous command, even between rendered frames.
    advanceToInputTime();
    if (!isFlying()) return;
    if (value) held.set(source, value);
    else held.delete(source);
    showInput();
  }
  const heading = createHeadingInput(readHeading, setHeading);
  for (const [id, direction] of [['direction-left', -1], ['direction-right', 1]]) {
    const button = $(id);
    button.onpointerdown = (e) => {
      if (!isAiming() || !e.isPrimary || e.button !== 0) return;
      button.setPointerCapture(e.pointerId);
      heading.begin(e.pointerId, direction, readTime());
    };
    button.onpointermove = (e) => {
      if (button.hasPointerCapture(e.pointerId) && !button.contains(document.elementFromPoint(e.clientX, e.clientY)))
        heading.end(e.pointerId, readTime(), false);
    };
    onPointerEnd(button, e => heading.end(e.pointerId, readTime(), e.type === 'pointerup'));
    // Keyboard and assistive-technology activation have no press duration.
    button.onclick = (e) => {
      if (!isAiming()) return;
      if (e.detail === 0) setHeading(readHeading() + direction * TAP_HEADING_DEGREES);
      else if (document.activeElement === button) $('viewer').focus({ preventScroll: true });
    };
  }
  // Each finger owns one axis. Sliding off its buttons returns that axis to neutral.
  pads.onpointerdown = (e) => {
    const button = e.target.closest('[data-command]');
    if (!isFlying() || !button || e.button !== 0) return;
    const axis = button.closest('.touch-axis');
    if ([...padPointers.values()].includes(axis)) return;
    e.preventDefault();
    padPointers.set(e.pointerId, axis);
    pads.setPointerCapture(e.pointerId);
    setInput(e.pointerId, Number(button.dataset.command));
  };
  pads.onpointermove = (e) => {
    const axis = padPointers.get(e.pointerId);
    if (!axis) return;
    const button = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-command]');
    setInput(e.pointerId, axis.contains(button) ? Number(button.dataset.command) : 0);
  };
  onPointerEnd(pads, e => {
    if (padPointers.delete(e.pointerId)) setInput(e.pointerId, 0);
  });
  // Non-pointer activation (keyboard or assistive technology) applies a short input.
  pads.onclick = (e) => {
    const button = e.target.closest('[data-command]');
    if (!button || e.detail !== 0 || !isFlying()) return;
    const source = Symbol();
    setInput(source, Number(button.dataset.command));
    setTimeout(() => setInput(source, 0), 200);
  };
  const arrows = { ArrowDown: 1, ArrowUp: -1, ArrowLeft: -2, ArrowRight: 2 };
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey ||
        e.target.closest?.('input:not(#heading-slider), select, textarea, dialog, [popover], [contenteditable=true]')) return;
    const command = arrows[e.key];
    const aiming = isAiming();
    const turn = aiming && Math.abs(command) === 2;
    const launch = aiming && e.code === 'Space' && !e.target.closest?.('button:not(#confirm-heading)');
    if (!turn && !launch && !(isFlying() && command)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (turn) heading.begin(e.key, Math.sign(command), readTime());
    else if (launch) confirmHeading();
    else setInput(e.key, command);
  });
  window.addEventListener('keyup', (e) => {
    heading.end(e.key, readTime(), true);
    if (held.has(e.key)) {
      e.preventDefault();
      setInput(e.key, 0);
    }
  });
  const canvas = $('canvas-host');
  // On the platform, a touch belongs to aiming, even in the orbit camera.
  // Half a screen of travel takes the nose from centre to the heading limit.
  const tapSlop = 8;
  let swipe = null;
  const launchButton = $('confirm-heading');
  function beginAim(e) {
    if (!isAiming() || e.pointerType !== 'touch') return;
    // Capture on the host even when starting on the instruction button so
    // releasing a swipe cannot also activate the button.
    canvas.setPointerCapture(e.pointerId);
    // Let the outside tap bubble to the open menu's dismissal handler.
    if (document.querySelector(':is(#camera-hud-toggle[aria-expanded=true], #sound-options:popover-open)')) return;
    e.stopPropagation();
    if (swipe) { swipe.cancelled = true; return; }
    if (!e.isPrimary) return;
    swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp,
      start: readHeading(), dragged: false, cancelled: false };
  }
  canvas.addEventListener('pointerdown', beginAim, true);
  launchButton.addEventListener('pointerdown', beginAim, true);
  function aimTouch(e) {
    if (e.pointerId !== swipe?.id || swipe.cancelled || !isAiming()) return;
    const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
    if (!swipe.dragged && Math.hypot(dx, dy) <= tapSlop) return;
    if (!swipe.dragged && Math.abs(dy) > Math.abs(dx)) { swipe.cancelled = true; return; }
    swipe.dragged = true;
    setHeading(snapHeading(swipe.start + dx / canvas.clientWidth * 2 * MAX_LAUNCH_HEADING_DEGREES));
  }
  canvas.addEventListener('pointermove', aimTouch, true);
  canvas.addEventListener('pointerup', e => {
    if (e.pointerId !== swipe?.id) return;
    aimTouch(e);
    const tap = !swipe.dragged && !swipe.cancelled && e.timeStamp - swipe.time <= MAX_TAP_MS && isAiming();
    swipe = null;
    if (tap) confirmHeading();
  }, true);
  // In flight, a held drag on the pilot's viewport controls both axes.
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !isFlying() || view() !== 'pilot' || touch || tilt.active) return;
    touch = { id: e.pointerId, x: e.clientX, y: e.clientY, pitch:0, turn:0 };
    stick.style.left = e.clientX+'px';
    stick.style.top = e.clientY+'px';
    moveStick(0,0);
    stick.hidden = false;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== touch?.id) return;
    const dx = e.clientX - touch.x,
      dy = e.clientY - touch.y;
    const pitch = stickAxis(dy), turn = stickAxis(dx);
    if (pitch === touch.pitch && turn === touch.turn) return;
    // Commit both axes at the same instant, without rendering per pointermove.
    advanceToTiltTime?.();
    if (!touch || !isFlying()) return;
    touch.pitch = pitch;
    touch.turn = turn;
    moveStick(34*turn,34*pitch);
  });
  onPointerEnd(canvas, e => {
    if (e.pointerId === swipe?.id) swipe = null;
    if (e.pointerId !== touch?.id) return;
    if (isFlying()) advanceToInputTime();
    touch = null;
    stick.hidden = true;
  });
  function releaseInput() {
    heading.cancel();
    swipe = null;
    if (isFlying()) advanceToInputTime();
    clearInput();
  }
  window.addEventListener('blur', releaseInput);
  // During rotation the buttons move away from the fingers. Some browsers
  // keep pointer capture across this change without sending pointercancel.
  matchMedia('(orientation: portrait)').addEventListener('change', releaseInput);
  return { tilt, pilotInput, clearInput, releaseInput, advanceHeading: heading.advance, stopHeading: heading.cancel };
}
