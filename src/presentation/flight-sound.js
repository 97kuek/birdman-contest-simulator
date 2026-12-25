import { createPedalSound } from './pedal-sound.js';
import { byId } from './dom.js';
import { RADIANS_PER_DEGREE as rad } from '../domain/units.js';

const PREFS_KEY = 'ryukai.sound.v1';
const AUDIBLE_PHASES = new Set(['align', 'countdown', 'run', 'glide', 'landing', 'result', 'ruling']);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Sound-design thresholds only. The wing solver supplies the signed distance
// to its lift peak, so the rumble follows angle of attack, not a fixed speed.
export function airframeResponse(previous, sample) {
  const dt = sample.t - previous?.t;
  if (sample.t < .25 || !Number.isFinite(sample.stallExcess)) return { buffet: 0, flex: 0 };
  const buffet = clamp((sample.stallExcess / rad + 2) / 2.5, 0, 1);
  if (!(dt > 0 && dt < .25)) return { buffet, flex: 0 };
  const load = Math.abs((sample.wing?.utilization ?? 0) - (previous.wing?.utilization ?? 0)) / dt;
  const hip = Math.abs((sample.bodyShift ?? 0) - (previous.bodyShift ?? 0)) / dt;
  const flex = clamp(Math.max((load - .16) / .49, (hip - .17) / .13), 0, 1);
  return { buffet, flex };
}

function mixer(context) {
  function gain(destination, value = 0) {
    const node = context.createGain();
    node.gain.value = value;
    node.connect(destination);
    return node;
  }
  const ambience = gain(context.destination), instruments = gain(context.destination);
  const windFilter = context.createBiquadFilter(), boatPan = context.createStereoPanner();
  windFilter.type = 'lowpass';
  windFilter.Q.value = -.5;
  windFilter.connect(ambience);
  boatPan.connect(ambience);
  const shore = gain(ambience), wind = gain(windFilter), motor = gain(boatPan);
  const buffet = gain(ambience), frame = gain(ambience);
  const footsteps = gain(ambience);
  const runners = [-1, 0, 1].map(side => {
    const pan = context.createStereoPanner();
    pan.pan.value = side * 0.55;
    pan.connect(footsteps);
    return pan;
  });
  let outboard, lastRate, pedalSound;
  const parameters = new Map();
  function smooth(param, value, time) {
    if (parameters.get(param) === value) return;
    parameters.set(param, value);
    const now = context.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, time);
  }
  function level(node, value) {
    smooth(node.gain, value, .018);
  }

  const recordings = new Map(), pending = new Set();
  function play(buffer, destination, loop = false, volume = 1, offset = 0, duration) {
    const player = context.createBufferSource();
    const envelope = gain(destination, volume);
    player.buffer = buffer;
    player.loop = loop;
    player.connect(envelope);
    player.onended = () => { player.disconnect(); envelope.disconnect(); };
    player.start(0, offset, duration);
    return player;
  }
  function load(name) {
    if (recordings.has(name) || pending.has(name)) return;
    pending.add(name);
    fetch('./sound/' + name + '.mp3').then(response => {
      if (!response.ok) throw new Error(response.statusText);
      return response.arrayBuffer();
    }).then(bytes => context.decodeAudioData(bytes)).then(buffer => {
      recordings.set(name, buffer);
      if (name === 'outboard') outboard = play(buffer, motor, true);
      if (name === 'shore') play(buffer, shore, true);
    }).catch(() => { /* A missing recording must not interrupt piloting. */ })
      .finally(() => pending.delete(name));
  }

  let windReady = false;
  function prepareAmbience() {
    for (const name of ['shore', 'deck-run', 'splash', 'outboard', 'creak']) load(name);
    if (windReady) return;
    windReady = true;
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = buffer.getChannelData(0);
    let filtered = 0;
    for (let i = 0; i < samples.length; i++) {
      filtered = 0.94 * filtered + 0.06 * (2 * Math.random() - 1);
      samples[i] = filtered;
    }
    play(buffer, wind, true);
    // Modulate the low frequencies of the same air stream. An audio-rate
    // oscillator avoids broken pulses on slow renders and never sounds alone.
    const bass = context.createBiquadFilter();
    bass.type = 'lowpass';
    bass.frequency.value = 285;
    const flutter = gain(buffet, 1);
    wind.connect(bass).connect(flutter);
    const shake = context.createOscillator();
    shake.frequency.value = 9.3;
    shake.connect(gain(flutter.gain, .74));
    shake.start();
  }

  const joints = [[.18, .65], [1.61, .65], [3.03, .79]];
  let previous, nextCreak = 0, joint = 0;
  return {
    prepareAmbience,
    enable(environment, electronic, running = false, insideGlider = false) {
      level(footsteps, environment && running ? 1 : 0);
      level(ambience, environment ? 1 : 0);
      level(instruments, electronic ? 1 : 0);
      level(frame, environment && insideGlider ? 1 : 0);
      if (!environment || !insideGlider) {
        previous = null;
        level(buffet, 0);
      }
    },
    airframe(sample) {
      const { buffet: rumble, flex } = airframeResponse(previous, sample);
      previous = sample;
      smooth(buffet.gain, Math.round(35 * rumble) / 20, .07);
      const wood = recordings.get('creak');
      if (!wood || flex < .12 || context.currentTime < nextCreak) return;
      const [offset, duration] = joints[joint++ % joints.length];
      play(wood, frame, false, .13 + .28 * flex, offset, duration);
      nextCreak = context.currentTime + 1.1;
    },
    surroundings(height, distance, speed, cockpit, boatRange, boatSpeed, boatSide, wet) {
      const throttle = clamp(boatSpeed / 8, 0, 1);
      // Follow the moving listener so boarding the chase boat swells into its close engine sound.
      const proximity = 1 / (1 + boatRange / 12);
      const engineGain = (0.72 + 0.28 * throttle) * proximity;
      // Keep the engine centred when the listener is on the chase boat.
      smooth(boatPan.pan, Math.round(82 * boatSide * clamp(boatRange / 5, 0, 1)) / 100, .12);
      smooth(windFilter.frequency, 950 + 50 * Math.round(clamp(speed, 0, 16) * (cockpit ? 8 : 6)), .14);
      level(motor, engineGain * (1.35 + 1.05 * proximity));
      const rate = Math.round(88 + 14 * throttle) / 100;
      if (outboard && rate !== lastRate) {
        outboard.playbackRate.setTargetAtTime(rate, context.currentTime, .16);
        lastRate = rate;
      }
      level(shore, 0.30 / (1 + height / 7 + distance / 85));
      level(wind, wet ? 0 : Math.round(clamp(speed / 13, 0, 1) ** 2 * (cockpit ? 36 : 16)) / 100);
    },
    drive(sample, range, moving) {
      if (sample.rpm > 0 && moving) pedalSound ??= createPedalSound(context, ambience);
      pedalSound?.(moving ? sample.rpm ?? 0 : 0, moving ? sample.watts ?? 0 : 0, range, sample.cadence);
    },
    footfall(side, contact, view) {
      const buffer = recordings.get('deck-run');
      if (!buffer) return;
      // Eight different shoe contacts cut from one run, 320 ms per contact.
      const clip = (contact + (side + 1) * 3) % 8;
      const distanceGain = view === 'boat' ? 0.16 : view === 'pilot' ? 1 : 0.58;
      const volume = (side === 0 ? 0.68 : 0.23) * distanceGain;
      play(buffer, runners[side + 1], false, volume, clip * 0.32, 0.32);
    },
    effect(name, volume) {
      if (recordings.has(name)) play(recordings.get(name), ambience, false, volume);
    },
    pulse(hz) {
      const signal = context.createOscillator();
      const envelope = gain(instruments);
      const now = context.currentTime;
      signal.frequency.value = hz;
      envelope.gain.setValueAtTime(0, now);
      envelope.gain.linearRampToValueAtTime(0.065, now + 0.006);
      envelope.gain.linearRampToValueAtTime(0, now + 0.06);
      signal.connect(envelope);
      signal.onended = () => { signal.disconnect(); envelope.disconnect(); };
      signal.start(now);
      signal.stop(now + 0.061);
    },
  };
}

export function setupFlightSound() {
  const instrument = byId('instrument-audio'), environment = byId('environment-audio');
  const dialog = byId('source-dialog');
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) instrument.disabled = environment.disabled = true;
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY));
    instrument.checked = saved?.instrument ?? true;
    environment.checked = saved?.environment ?? true;
  } catch { /* Storage is optional in private browsing. */ }

  let context, mix, phase, lastPulse = -Infinity;
  function available() {
    return !document.hidden && !dialog.open;
  }
  function gates(cockpit) {
    const audible = available() && AUDIBLE_PHASES.has(phase);
    const flying = cockpit && phase === 'glide';
    mix?.enable(audible && environment.checked, audible && flying && instrument.checked, phase === 'run', flying);
  }
  function unlock() {
    if (!Audio || (!environment.checked && !instrument.checked)) return;
    context ??= new Audio();
    mix ??= mixer(context);
    if (context.state !== 'running') context.resume().catch(() => {});
    if (environment.checked) mix.prepareAmbience();
  }
  for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', unlock);
  for (const id of ['previous-result', 'launch', 'retry', 'result-replay', 'confirm-heading', 'replay-play']) {
    byId(id).addEventListener('click', unlock);
  }
  // The design dialog is constructed after the user selects the aircraft.
  document.addEventListener('click', event => {
    if (event.target.closest('#design-fly')) unlock();
  }, true);
  for (const control of [instrument, environment]) control.onchange = () => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ instrument: instrument.checked, environment: environment.checked }));
    } catch { /* Settings still apply for this visit. */ }
    unlock();
    gates(document.body.dataset.camera === 'pilot');
  };
  const silence = () => { mix?.enable(false, false); lastPulse = -Infinity; };
  document.addEventListener('visibilitychange', silence);
  window.addEventListener('pagehide', silence);
  new MutationObserver(() => { if (dialog.open) silence(); }).observe(dialog, { attributes: true, attributeFilter: ['open'] });

  return {
    silence,
    update(nextPhase, sample, reading, view, boatRange, boatSpeed, aircraftRange = 0, boatSide = 0) {
      const cockpit = view === 'pilot';
      if (nextPhase === 'setup' && view === 'boat') nextPhase = 'align';
      if (phase !== nextPhase) lastPulse = -Infinity;
      phase = nextPhase;
      if (!mix || !sample) return;
      gates(cockpit);
      if (!available() || !AUDIBLE_PHASES.has(phase) || context.state !== 'running') return;
      if (environment.checked) {
        if (cockpit && phase === 'glide') mix.airframe(sample);
        mix.drive(sample, aircraftRange, phase === 'run' || phase === 'glide' || phase === 'countdown');
        mix.surroundings(sample.bottomHeight, sample.distance ?? 0, reading.airspeed, cockpit, boatRange, boatSpeed, boatSide, phase === 'landing' || phase === 'result');
      }
      if (phase === 'glide' && cockpit && instrument.checked && reading.toneHz) {
        if (sample.t < lastPulse || sample.t - lastPulse >= reading.intervalSeconds) {
          mix.pulse(reading.toneHz);
          lastPulse = sample.t;
        }
      } else lastPulse = -Infinity;
    },
    step(side, contact, view) {
      if (phase === 'run' && available() && environment.checked && context?.state === 'running')
        mix.footfall(side, contact, view);
    },
    splash(sample) {
      if (available() && environment.checked && context?.state === 'running')
        mix.effect('splash', clamp(0.65 + Math.abs(sample.verticalSpeed) * 0.12, 0.65, 0.8));
    },
  };
}
