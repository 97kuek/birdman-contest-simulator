import { byId } from './dom.js';
import { teamSound } from './team-sound.js';

// The menu mix stays independent of the aircraft's instrument and wind buses.
export function setupMenuSound() {
  const music = byId('menu-music'), effects = byId('menu-effects');
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) {
    music.disabled = effects.disabled = true;
    return;
  }
  const preference = 'birdman.menu-sound.v1';
  try {
    const saved = JSON.parse(localStorage.getItem(preference));
    music.checked = saved?.music ?? true;
    effects.checked = saved?.effects ?? true;
  } catch { /* Use the switches for this visit. */ }

  const tracks = new Map();
  let context, team, volume, theme, lastStage, lastClick = -Infinity;
  let airborne = false, cheer, starter;
  const allowed = () => !document.hidden && !byId('source-dialog').open && !byId('graphics-recovery').open;
  const live = () => allowed() && effects.checked && byId('camera-hud-toggle').getAttribute('aria-expanded') !== 'true'
    && !byId('sound-options').matches(':popover-open');
  function load(name) {
    if (!tracks.has(name)) {
      const file = fetch(new URL('sound/' + name + '.mp3', document.baseURI))
        .then(response => response.arrayBuffer()).then(bytes => context.decodeAudioData(bytes))
        .catch(() => { tracks.delete(name); });
      tracks.set(name, file);
    }
    return tracks.get(name);
  }
  function refresh() {
    if (!context) return;
    const stage = document.body.dataset.stage;
    team.update(stage, live(), byId('record-board').dataset);
    if (stage !== 'flight') airborne = false;
    if (starter && (!['countdown','flight'].includes(stage) || !live())) {
      starter.stop();
      starter = null;
    }
    if (cheer && (stage !== 'flight' || !live())) {
      cheer.stop();
      cheer = null;
    }
    const levels = { setup: .22, transfer: .19, align: .17, countdown: .14, flight: airborne ? 0 : .16, result: .21 };
    const audible = music.checked && allowed() && byId('startup').inert;
    const level = audible ? levels[stage] ?? 0 : 0;
    volume.gain.setTargetAtTime(level, context.currentTime, !audible ? .06 : airborne ? .68 : .32);
    if (stage !== lastStage && stage === 'result' &&
        ['scored', 'rings'].includes(byId('record-board').dataset.outcome)) cue('finish', .44, 1);
    lastStage = stage;
  }
  async function unlock() {
    if (!music.checked && !effects.checked) return;
    if (!context) {
      context = new Audio();
      team = teamSound(context, load);
      volume = context.createGain();
      volume.gain.value = 0;
      volume.connect(context.destination);
    }
    if (context.state !== 'running') context.resume().catch(() => {});
    refresh();
    if (effects.checked) { for (const name of ['launch','switch','finish','wind-pass','departure','count','go','team','cheer']) load(name); }
    if (!music.checked || theme) return;
    const buffer = await load('summer-flight');
    if (!buffer || theme) return;
    theme = context.createBufferSource();
    theme.buffer = buffer;
    theme.loop = true;
    theme.connect(volume);
    theme.start();
  }
  async function cue(name, level, rate, side = 0) {
    if (!context || !effects.checked) return;
    const start = performance.now(), buffer = await load(name);
    if (context.state !== 'running' || !buffer || !effects.checked || !allowed() || performance.now() - start > 400) return;
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    gain.gain.value = level;
    source.connect(gain);
    if (side && context.createStereoPanner) {
      const pan = context.createStereoPanner();
      pan.pan.setValueAtTime(side, context.currentTime);
      pan.pan.linearRampToValueAtTime(-side * .4, context.currentTime + .44);
      gain.connect(pan).connect(context.destination);
    } else gain.connect(context.destination);
    if (name === 'count' || name === 'go') {
      if (!live() || document.body.dataset.stage !== (name==='go'?'flight':'countdown')) return;
      starter?.stop();
      starter = source;
      source.onended = () => { if (starter === source) starter = null; };
    }
    if (name === 'departure') {
      if (!live() || document.body.dataset.stage !== 'flight') return;
      cheer = source;
      source.onended = () => { if (cheer === source) cheer = null; };
    }
    source.start();
  }
  function press(target) {
    if (performance.now() - lastClick < 55) return;
    lastClick = performance.now();
    if (target.closest('#launch, #design-fly, #retry, #next-course')) cue('launch', .94, .95);
    else cue('switch', .26, 1.18);
  }
  // Preload when ready. Some browsers require pointerup (touch) or a
  // keyboard gesture to resume a suspended AudioContext.
  document.addEventListener('flight-ready', unlock, { once: true });
  for (const type of ['pointerdown','pointerup','keydown','click']) {
    document.addEventListener(type, () => {
      if (!context || context.state !== 'running') unlock();
    }, true);
  }
  document.addEventListener('liftoff', () => {
    airborne = true;
    refresh();
  });
  document.addEventListener('start-signal', ({detail}) => cue(detail, detail==='go'?.72:.52, 1));
  document.addEventListener('team-cheer', () => {
    team?.departure();
    cue('departure', .61, 1);
  });
  document.addEventListener('flight-milestone', ({detail}) => team?.milestone(detail));
  document.addEventListener('click', event => {
    const target = event.target.closest('button, summary, input');
    if (target && !target.closest('#confirm-heading, #touch-controls, #pedal-controls, [type=range]')) press(target);
  }, true);
  music.onchange = effects.onchange = () => {
    try { localStorage.setItem(preference, JSON.stringify({ music: music.checked, effects: effects.checked })); }
    catch { /* Storage is optional. */ }
    unlock();
    refresh();
  };
  document.addEventListener('flight-confirm', () => cue('switch', .45, .82));
  document.addEventListener('ring-pass', ({ detail }) => {
    if (detail) cue('wind-pass', .59, Math.max(.88, Math.min(1.18, detail.speed / 7.4)), detail.side);
  });
  document.addEventListener('visibilitychange', refresh);
  const observer = new MutationObserver(refresh);
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-stage'] });
  observer.observe(byId('camera-hud-toggle'), { attributes: true, attributeFilter: ['aria-expanded'] });
  byId('sound-options').addEventListener('toggle', refresh);
  for (const id of ['source-dialog', 'graphics-recovery']) observer.observe(byId(id), { attributes: true, attributeFilter: ['open'] });
}
