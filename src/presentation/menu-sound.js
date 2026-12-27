import { sceneMusic, sceneTrack } from './scene-music.js';
import { menuEffects, soundBank } from './sound-assets.js';
import { byId } from './dom.js';
import { resultSound, teamSound } from './team-sound.js';

// Read pre-action button state in the capture phase. Checkboxes already
// reflect the new value at this point. Keep continuous controls silent.
export function menuCue(button) {
  const { id, dataset, type, checked } = button;
  if (button.disabled || button.closest('#confirm-heading, #touch-controls, #pedal-controls, [type=range]') ||
      (button.tagName === 'INPUT' && type !== 'checkbox')) return null;
  if (type === 'checkbox') return ['plip', .28, checked ? 1.32 : .78];
  switch (id) {
    case 'launch': case 'relay-start': case 'design-fly': case 'retry': case 'next-course':
      return ['launch', .48, 1];
    case 'aircraft-prev': case 'aircraft-next':
      return id === 'aircraft-prev' ? ['plip', .44, .94, -.53] : ['plip', .44, 1.12, .53];
    case 'result-replay': return ['swish', .62, .77, .5];
    case 'replay-close': return ['swish', .48, 1.12, -.5];
    case 'replay-play': return ['plip', .29, dataset.state === 'pause' ? .76 : 1.23];
    case 'zoom-in': case 'zoom-out': return ['switch', .24, id === 'zoom-in' ? 1.2 : .84];
    case 'camera-reset': case 'chart-switch': return ['swish', .38, 1.32];
    case 'camera-hud-toggle': return ['plip', .31, button.getAttribute('aria-expanded') === 'true' ? .73 : 1.18];
    case 'return-to-setup': case 'design-close': case 'design-undo': case 'design-overview':
      return ['plip', .32, .73];
    case 'sound-settings': return ['plip', .31, button.popoverTargetElement?.matches(':popover-open') ? .73 : 1.18];
    case 'design-state': case 'redesign':return ['swish', .36, 1.08];
    case 'design-plus': return ['switch', .19, 1.34];
    case 'design-less': return ['switch', .19, .87];
    case 'design-trim': return null;
  }
  if (dataset.part) return ['plip', .25, {wing:1.08,body:.95,tail:1.27}[dataset.part]];
  if (dataset.key) return ['swish',.19,1.27];
  if (dataset.view) return ['swish', .45, 1.15];
  if (button.matches('[data-close], .dialog-top button')) return ['plip', .32, .73];
  if (button.matches('[aria-haspopup=dialog]')) return ['plip', .32, 1.18];
  return ['switch', .32, 1];
}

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

  let load;
  let context, team, volume, musicFor, lastStage, lastClick = -Infinity;
  let airborne = false, cheer, starter, musicReturn = 0;
  // Sprites are tied to the simulation cues, so a paused countdown never
  // answers the next wing or plays the team through a retry.
  let voice;
  const lines = {
    '左翼、いいですか？':[.01,1.2,1.17,0], '右翼、いいですか？':[2.56,1.1,1.12,0],
    '左、いいですか？':[6.14,1.03,1.04,0], '右、いいですか？':[7.6,1.1,1.11,0],
    left:[1.60,.46,.97,-.65], right:[4.05,.45,1.08,.65], '行きます':[5,.62,1.13,0],
  };
  async function shout(file, [offset,length,rate,side], stage, level) {
    if (!context || !live()) return;
    const start = context.currentTime;
    const buffer = await load(file);
    if (!buffer || !live() || document.body.dataset.stage !== stage ||
        context.state !== 'running' || context.currentTime-start > .14) return;
    voice?.stop();
    const source = context.createBufferSource(), volume = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    volume.gain.value = level;
    source.connect(volume);
    if (side && context.createStereoPanner) {
      const pan = context.createStereoPanner();
      pan.pan.value = side;
      volume.connect(pan).connect(context.destination);
    } else volume.connect(context.destination);
    voice = source;
    source.onended = () => { if (voice === source) voice = null; };
    source.start(0,offset,length);
  }
  document.addEventListener('wing-call',({detail})=>{
    if (lines[detail]) shout('roll-call',lines[detail],'countdown',detail==='left'||detail==='right'?.39:.48);
  });
  const allowed = () => !document.hidden && !byId('portrait-notice').open &&
    !byId('leave-match').open && !byId('source-dialog').open && !byId('graphics-recovery').open;
  const live = () => allowed() && effects.checked && byId('camera-hud-toggle').getAttribute('aria-expanded') !== 'true'
    && !byId('sound-options').matches(':popover-open');
  function refresh() {
    if (!context) return;
    const editing = byId('designer')?.open;
    const stage = editing ? 'setup' : document.body.dataset.stage;
    const board = byId('record-board').dataset;
    const scoring = stage === 'result' && ((lastStage === 'landing' && board.outcome === 'scored') ||
      (lastStage === 'ruling' && board.reaction === 'podium'));
    if (voice && (!live() || stage !== lastStage)) { voice.stop(); voice = null; }
    if (stage === 'transfer' && lastStage !== stage) shout('team',[2.42,1.58,1,-.44],stage,.23);
    const reaction = team.update(stage, live(), board) ?? 0;
    if (scoring && live() && byId('new-stamp').hidden === false) cue('swish',.32,1.26,-.38);
    if (scoring) {
      if (live()) musicReturn = context.currentTime + reaction;
    }
    if (stage !== 'result' || !live()) musicReturn = 0;
    if (stage !== 'flight') airborne = false;
    if (starter && (!['countdown','flight'].includes(stage) || !live())) {
      starter.stop();
      starter = null;
    }
    if (cheer && (stage !== 'flight' || !live())) {
      cheer.stop();
      cheer = null;
    }
    const levels = { setup: editing ? .21 : .26, replay: .16, transfer: .23, align: .20, countdown: .15, flight: airborne ? 0 : .16, result: .24 };
    const audible = music.checked && allowed() && byId('startup').inert;
    const level = audible ? levels[stage] ?? 0 : 0;
    musicFor(music.checked ? sceneTrack(stage,editing) : null);
    const now = context.currentTime;
    const duck = audible && musicReturn > now;
    volume.gain.cancelScheduledValues(now);
    volume.gain.setTargetAtTime(duck ? .055 : level, now, !audible ? .06 : airborne ? .68 : .32);
    if (duck) volume.gain.setTargetAtTime(level, musicReturn, .4);
    if (scoring || (stage !== lastStage && stage === 'result' && board.outcome === 'rings')) {
      if (board.reaction === 'podium') cue('finish', .52, 1.14);
      else if (board.reaction === 'lead') cue('finish', .54, 1.21);
      else if (board.reaction === 'close') cue('near-miss', .48, 1);
      else if (board.reaction === 'short') cue('plip', .35, .68);
      else if (scoring) {
        const {finish, rate} = resultSound(board);
        cue('finish', finish, rate);
      } else cue('finish', .48, 1.08);
    }
    lastStage = stage;
  }
  async function unlock() {
    if (!music.checked && !effects.checked) return;
    if (!context) {
      context = new Audio();
      load = soundBank(context);
      team = teamSound(context, load);
      volume = context.createGain();
      volume.gain.value = 0;
      musicFor = sceneMusic(context, volume, load);
      volume.connect(context.destination);
    }
    if (context.state !== 'running') context.resume().catch(() => {});
    refresh();
    if (effects.checked) for (const name of menuEffects) load(name);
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
    source.start(0,name === 'departure' ? .5 : 0);
  }
  // A soft pointer tick after the first gesture, never on touch or while flying.
  let lastHover = -Infinity;
  const focusTick = event => {
    if (!context || (event.type==='pointerover' && event.pointerType!=='mouse')) return;
    const target = event.target.closest?.('#flight-settings button, .result-actions button, .lake-sheet button, .lake-sheet label');
    if (!target || target.disabled || target.contains(event.relatedTarget)) return;
    const now = performance.now();
    if (now-lastHover<130 || now-lastClick<180) return;
    lastHover = now;
    cue('plip',.092,1.52);
  };
  document.addEventListener('pointerover',focusTick);
  document.addEventListener('focusin',event=>{
    if (event.target.matches?.(':focus-visible')) focusTick(event);
  });
  function press(target) {
    if (performance.now() - lastClick < 55) return;
    const sound = menuCue(target);
    if (!sound) return;
    lastClick = performance.now();
    cue(...sound);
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
  document.addEventListener('start-signal', ({detail}) => cue(detail, detail==='go'?.51:.34, 1));
  document.addEventListener('team-cheer', () => {
    cue('departure', .78, 1);
    shout('team',[8.17,1.95,1,.32],'flight',.26);
  });
  document.addEventListener('deck-reaction', ({detail}) => {
    if (live()) team?.deck(detail);
  });
  document.addEventListener('flight-milestone', ({detail}) => {
    if (!live()) return;
    team?.milestone(detail);
    if (['100','200','300','400','best'].includes(detail)) {
      const step=detail==='best'?5:Number(detail)/100;
      cue('wind-pass',.22+.045*step,.78+.11*step,step%2?.52:-.52);
    }
    if (detail==='flare') cue('plip',.33,1.47);
    if (detail==='clean') cue('swish', .35, 1.35, -.55);
    if (detail==='steady') cue('plip', .23, 1.17);
    if (detail==='skim') cue('wind-pass', .29, .94, .55);
    if (detail==='near') shout('team',[10.35,1.93,.98,-.38],'flight',.23);
  });
  document.addEventListener('click', event => {
    const target = event.target.closest('button, summary, input');
    if (target) press(target);
  }, true);
  music.onchange = effects.onchange = () => {
    try { localStorage.setItem(preference, JSON.stringify({ music: music.checked, effects: effects.checked })); }
    catch { /* Storage is optional. */ }
    unlock();
    refresh();
  };
  document.addEventListener('design-sound',({detail})=>{
    if (detail==='balanced') cue('confirm',.45,1.18);
    else cue('switch',.24,detail==='extend'?1.28:.81);
  });
  document.addEventListener('flight-confirm', () => cue('confirm', .23, 1.16));
  byId('flight-mode')?.addEventListener('change', () => cue('switch',.32,1.05));
  byId('difficulty').addEventListener('change', event => {
    cue('plip', .35, 1 + event.target.selectedIndex * .16);
  });
  document.addEventListener('ring-pass', ({ detail }) => {
    if (detail?.gate && live()) {
      cue('wind-pass', .52, .91+.11*detail.gate, detail.side);
      cue('plip',.33,1+.16*detail.count);
      if (detail.perfect) team?.milestone('perfect');
    } else if (detail && !detail.gate) cue('wind-pass', .59, Math.max(.88, Math.min(1.18, detail.speed / 7.4)), detail.side);
  });
  document.addEventListener('visibilitychange', refresh);
  document.addEventListener('portraitchange', refresh);
  new MutationObserver(records=>{
    if (records.some(r=>r.target.id==='designer')) refresh();
  }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
  const observer = new MutationObserver(refresh);
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-stage'] });
  observer.observe(byId('camera-hud-toggle'), { attributes: true, attributeFilter: ['aria-expanded'] });
  byId('sound-options').addEventListener('toggle', refresh);
  for (const id of ['source-dialog', 'graphics-recovery', 'leave-match']) observer.observe(byId(id), { attributes: true, attributeFilter: ['open'] });
}
