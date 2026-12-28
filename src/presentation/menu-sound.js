import { sceneMusic, sceneTrack } from './scene-music.js';
import { menuEffects, soundBank } from './sound-assets.js';
import { byId } from './dom.js';
import { isResultReveal, resultSound, teamSound } from './team-sound.js';
import { coachVoice, spinUp } from './coach-voice.js';
import { trialHorn } from './trial-horn.js';

import { menuCue, menuSounds, trialSounds } from './menu-cues.js';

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
  let context, team, volume, musicFor, lastStage;
  let airborne = false, cheer, starter, musicReturn = 0;
  const horns = new Map(), raceClips = new Map();
  // The final crossing and the change of stage can share one frame.
  function validRaceCue(id, stage) {
    if (stage === 'flight') return true;
    if (id !== 'finish' && id !== 'miss') return false;
    if (stage === 'landing') return true;
    return stage === 'result' && byId('record-board').dataset.outcome === (id === 'finish' ? 'trial' : 'miss');
  }
  // Sprites are tied to the simulation cues, so a paused countdown never
  // answers the next wing or plays the team through a retry.
  let voice, coach, requestId = 0;
  const speech = new Map();
  const lines = {
    '左翼、いいですか？':[.01,1.2,1.17,0], '右翼、いいですか？':[2.56,1.1,1.12,0],
    '左、いいですか？':[6.14,1.03,1.04,0], '右、いいですか？':[7.6,1.1,1.11,0],
    left:[1.60,.46,.97,-.65], right:[4.05,.45,1.08,.65], '行きます':[5,.62,1.13,0],
  };
  async function shout(file, [offset,length,rate,side], stage, level) {
    if (!context || !live()) return;
    // Start predecoded lines on the simulation tick. A slow first draw
    // of the cockpit can take longer than the late-network cutoff.
    const id = ++requestId;
    let buffer = speech.get(file);
    if (!buffer) {
      const start = context.currentTime;
      buffer = await load(file);
      if (!buffer || id !== requestId || !live() || context.currentTime-start > .14) return;
    }
    if (document.body.dataset.stage !== stage || context.state !== 'running') return;
    voice?.source.stop();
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
    voice = {source,stage};
    source.onended = () => { if (voice?.source === source) voice = null; };
    source.start(0,offset,length);
  }
  document.addEventListener('wing-call',({detail})=>{
    if (detail === 'ペラ回します！') shout('coach',spinUp,'countdown',.42);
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
    const scoring = isResultReveal(lastStage,stage,board);
    if (stage !== 'flight') coach = null;
    if (!live()) requestId++;
    if (voice && (!live() || stage !== voice.stage)) { voice.source.stop(); voice = null; }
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
    for (const [source, id] of raceClips) {
      if (live() && validRaceCue(id, stage)) continue;
      source.stop();
      raceClips.delete(source);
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
    if (scoring) {
      if (board.reaction === 'podium') cue('finish', .52, 1.14);
      else if (board.reaction === 'lead') cue('finish', .54, 1.21);
      else if (board.reaction === 'close') cue('near-miss', .48, 1);
      else if (board.reaction === 'short') cue('plip', .35, .68);
      else {
        const {finish, rate} = resultSound(board);
        cue('finish', finish, rate);
      }
    } else if (lastStage === 'landing' && stage === 'result' && board.outcome === 'miss') cue('plip',.32,.68);
    lastStage = stage;
  }
  async function unlock() {
    if (!music.checked && !effects.checked) return;
    if (!context) {
      context = new Audio();
      load = soundBank(context, (name,buffer) => {
        if (['roll-call','coach','team'].includes(name)) speech.set(name,buffer);
      });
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
  async function cue(name, level, rate, side = 0, race) {
    if (!context || !effects.checked) return;
    const start = performance.now();
    if (name === 'horn' && !horns.has(race)) horns.set(race, trialHorn(context, race));
    const buffer = await (name === 'horn' ? horns.get(race) : load(name));
    if (context.state !== 'running' || !buffer || !effects.checked || !allowed() || performance.now() - start > 400) return;
    if (race && (!live() || !validRaceCue(race, document.body.dataset.stage))) return;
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
    if (race) {
      raceClips.set(source, race);
      source.onended = () => raceClips.delete(source);
    }
    if (!race && (name === 'count' || name === 'go')) {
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
    // Let the impact speak first, then the low horn and the boat crew.
    if (race === 'finish' && name === 'horn') source.start(context.currentTime + .32);
    else if (race === 'finish' && name === 'cheer') source.start(context.currentTime + .72, 0, 2.64);
    else source.start(0,name === 'departure' ? .5 : 0);
  }
  // One sound per action. Buttons report pre-click state, native inputs
  // report the committed change (including label taps and keyboard input).
  let lastAction, lastTime = -Infinity;
  function respond(sound) {
    if (!sound) return;
    const now = performance.now();
    if (lastAction === sound && now - lastTime < 55) return;
    lastAction = sound;
    lastTime = now;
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
    cue('wind-pass', .49, 1.18, -.43, 'departure');
  });
  document.addEventListener('start-signal', ({detail}) => {
    cue(detail, detail==='go'?.51:.34, 1);
    if (detail==='go') cue('swish',.31,.76,.48,'push');
  });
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
    if (detail==='best') cue('confirm',.4,1.24);
    if (detail==='flare') cue('plip',.33,1.47);
    if (detail==='clean') cue('swish', .35, 1.35, -.55);
    if (detail==='steady') cue('plip', .23, 1.17);
    if (detail==='skim') cue('wind-pass', .29, .94, .55);
    if (detail==='near') shout('team',[10.35,1.93,.98,-.38],'flight',.23);
  });
  document.addEventListener('click', event => {
    const target = event.target.closest('button, summary');
    if (target) respond(menuCue(target));
  }, true);
  music.onchange = effects.onchange = () => {
    try { localStorage.setItem(preference, JSON.stringify({ music: music.checked, effects: effects.checked })); }
    catch { /* Storage is optional. */ }
    unlock();
    refresh();
  };
  document.addEventListener('change', ({target}) => {
    if (target.matches('input, select')) respond(menuCue(target));
  }, true);
  document.addEventListener('design-sound',({detail}) => respond(menuSounds[detail]));
  document.addEventListener('design-launch', () => respond(menuSounds.start));
  document.addEventListener('division-preview', ({detail}) => respond(detail==='powered' ? menuSounds.next : menuSounds.previous));
  document.addEventListener('flight-confirm', () => cue('confirm', .23, 1.16));
  document.addEventListener('trial-cue', ({detail}) => {
    if (!context || !live() || document.body.dataset.stage !== 'flight') return;
    const {cue:id,pan} = detail;
    coach ??= coachVoice();
    const clip = coach(detail,context.currentTime);
    if (clip) shout('coach',clip,'flight',.37);
    if (id === 'turn' || id === 'return' || id === 'finish') cue('horn', id==='finish'?.18:.16, 1, pan, id);
    for(const [name,gain,rate] of trialSounds[id]??[]) cue(name,gain,rate,pan,id);
    if(id==='return' || id==='last')team?.milestone(id);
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
