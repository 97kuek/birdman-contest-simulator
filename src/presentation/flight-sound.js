import { flightEffects, soundBank } from './sound-assets.js';
import { flightAudioTriggers } from './menu-cues.js';
import { createPedalSound } from './pedal-sound.js';
import { byId } from './dom.js';
import { buffetAt } from '../application/flight-feel.js';

const PREFS_KEY = 'ryukai.sound.v1';
const AUDIBLE_PHASES = new Set(['transfer', 'align', 'countdown', 'run', 'glide', 'landing', 'result', 'ruling']);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Sound-design thresholds only. The wing solver supplies the signed distance
// to its lift peak, so the rumble follows angle of attack, not a fixed speed.
export function airframeResponse(previous, sample) {
  const dt = sample.t - previous?.t;
  const buffet = buffetAt(sample);
  if (!Number.isFinite(sample.stallExcess) || !(dt > 0 && dt < .25))
    return { buffet, flex: 0, slide: 0 };
  const load = Math.abs((sample.wing?.utilization ?? 0) - (previous.wing?.utilization ?? 0)) / dt;
  const speed = Number.isFinite(sample.bodyShift) && Number.isFinite(previous.bodyShift)
    ? (sample.bodyShift - previous.bodyShift) / dt : 0;
  const slide = Math.sign(speed) * clamp((Math.abs(speed) - .035) / .265, 0, 1);
  const flex = sample.t < .25 ? 0 : clamp(Math.max((load - .16) / .49, (Math.abs(speed) - .17) / .13), 0, 1);
  return { buffet, flex, slide };
}

// Preserve the sensor model. Only cue deviations the pilot can act on.
export function instrumentCue(reading,t) {
  if (!reading.toneHz) return;
  if (!reading.cruise) return [reading.toneHz,reading.intervalSeconds];
  if (reading.stall) return [360,.56];
  if (reading.approach === 'imminent') return [710,.44];
  if (reading.low) return [710,Math.max(.68,reading.intervalSeconds)];
  const delta = reading.airspeed-reading.cruise;
  // A shallower, slower glide in ground effect is intentional.
  if (reading.approach === 'skim' && delta < 0) return;
  if (t>2 && Math.abs(delta)>1.2) return [delta<0?440:980,3.6];
}

// Fine rain stays behind the wind. Descending towards the lake changes
// the aerodynamic wash, not the intensity of the rainfall.
export function drizzleMix(speed, cockpit, wet, time) {
  if (wet) return { level: .055, cutoff: 1600 };
  const rush = clamp(speed / 14, 0, 1);
  const drift = .008 * Math.sin(time * .63) + .004 * Math.sin(time * 1.31);
  return {
    level: Math.round(((cockpit ? .084 : .067) + .022 * rush + drift) * 1000) / 1000,
    cutoff: (cockpit ? 2350 : 2800) + 50 * Math.round(12 * rush),
  };
}

// Incoming crosswind is positive from the right. A high, wide return
// builds only while the aircraft travels close to the lake. A rising
// parcel of air opens the noise filter, sinking air darkens it.
export function lakeAirMix(sample, speed, skim, wet) {
  const rush = wet ? 0 : clamp(speed/14,0,1);
  const cross = clamp((sample.crosswind ?? 0)/1.6,-1,1);
  const draft = clamp((sample.updraft ?? 0)/.21,-1,1);
  const effect = clamp((1-(sample.groundFactor ?? 1))/.65,0,1);
  const surface = wet ? 0 : skim*(.55+.75*effect);
  return {
    surface, draft, cross,
    gust:rush*(.13*Math.abs(cross)+.056*Math.abs(draft)),
    pan: .72*cross,
  };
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
  const slip = context.createBiquadFilter(), pass = context.createStereoPanner();
  slip.type = 'bandpass';
  slip.Q.value = .8;
  slip.connect(pass).connect(ambience);
  const wash = gain(slip);
  const waterReturn = context.createBiquadFilter();
  waterReturn.type = 'bandpass';
  waterReturn.frequency.value = 1260;
  waterReturn.Q.value = .45;
  waterReturn.connect(ambience);
  const sprayTail = gain(waterReturn);
  const jointPan = context.createStereoPanner();
  jointPan.connect(ambience);
  // Turbulent air around the fairing and a wider, higher return from the
  // water. Independent noise on either side avoids a mono centre drone.
  const edges = [-1,1].map(side=>{
    const pan = context.createStereoPanner(), filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = .68;
    pan.pan.value = side*.81;
    filter.connect(pan).connect(ambience);
    return {side, filter, input:gain(filter)};
  });
  const shore = gain(ambience), wind = gain(windFilter), motor = gain(boatPan);
  const rainFilter = context.createBiquadFilter();
  rainFilter.type = 'lowpass';
  rainFilter.Q.value = -.6;
  rainFilter.connect(ambience);
  const buffet = gain(ambience), frame = gain(jointPan), drizzle = gain(rainFilter);
  const fabric = context.createBiquadFilter();
  fabric.type = 'bandpass';
  fabric.Q.value = .87;
  const rustle = gain(fabric);
  fabric.connect(ambience);
  const footsteps = gain(ambience);
  const runners = [-1, 0, 1].map(side => {
    const pan = context.createStereoPanner();
    pan.pan.value = side * 0.55;
    pan.connect(footsteps);
    return pan;
  });
  let outboard, lastRate, pedalSound, tailPlaying = false;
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

  const recordings = new Map();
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
  const load = soundBank(context, (name, buffer) => {
    recordings.set(name, buffer);
    if (name === 'outboard') outboard = play(buffer, motor, true);
    if (name === 'shore') play(buffer, shore, true);
    if (name === 'rain') play(buffer, drizzle, true);
  });

  let rainRequested = false;
  let windReady = false;
  function prepareAmbience() {
    for (const name of flightEffects) load(name);
    if (windReady) return;
    windReady = true;
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = buffer.getChannelData(0);
    let filtered = 0;
    for (let i = 0; i < samples.length; i++) {
      filtered = 0.94 * filtered + 0.06 * (2 * Math.random() - 1);
      samples[i] = filtered;
    }
    for (const {input,side} of edges) {
      const air = context.createBuffer(1,Math.floor(context.sampleRate*(4.3+.63*side)),context.sampleRate);
      const data = air.getChannelData(0);
      let slow=0;
      for(let i=0;i<data.length;i++){
        const x=2*Math.random()-1;
        slow=.985*slow+.015*x;
        data[i]=(.22*x+.78*slow)*(.7+.29*Math.sin(17*i/data.length*Math.PI+side)**2);
      }
      play(air,input,true);
    }
    play(buffer, wind, true);
    play(buffer, rustle, true).playbackRate.value = 2.18;
    play(buffer,sprayTail,true).playbackRate.value=1.89;
    play(buffer, wash, true).playbackRate.value = 1.38;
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
  let previous, nextCreak = 0, joint = 0, nextStep = 0, step = 0;
  return {
    prepareAmbience,
    enable(environment, electronic, running = false, insideGlider = false) {
      level(footsteps, environment && running ? .76 : 0);
      level(ambience, environment ? 1 : 0);
      level(instruments, electronic ? 1 : 0);
      level(frame, environment && insideGlider ? 1 : 0);
      if (!environment && tailPlaying) {
        tailPlaying=false;
        sprayTail.gain.cancelScheduledValues(context.currentTime);
        sprayTail.gain.setTargetAtTime(0,context.currentTime,.02);
      }
      if (!environment || !insideGlider) {
        previous = null;
        level(buffet, 0);
        level(rustle, 0);
      }
    },
    carry() {
      if (context.currentTime < nextStep) return;
      const wood = recordings.get('deck-run');
      if (!wood) return;
      const foot = step++ % 8;
      nextStep = context.currentTime + (foot%2 ? .33 : .16);
      play(wood,runners[foot%3],false,foot%2 ? .13 : .2,foot*.32,.32).playbackRate.value = .87 + .04*(foot%4);
    },
    airframe(sample, cues) {
      const { buffet: rumble, flex, slide } = airframeResponse(previous, sample);
      previous = sample;
      smooth(buffet.gain, 1.75*rumble*(cues?.flutter ?? 1), .055);
      // The fine folds sweep past the harness only while the pilot moves.
      // A held control or a replay seek should leave no continuous hiss.
      if (slide) {
        const folds = Math.sin(460*sample.bodyShift);
        smooth(fabric.frequency, 2210 + 580*slide + 330*folds, .026);
        smooth(rustle.gain, Math.abs(slide)*(.18 + .055*folds), .024);
      } else smooth(rustle.gain, 0, .048);
      const wood = recordings.get('creak');
      const tension = Math.max(flex,(cues?.loading ?? 0)*.79);
      if (!wood || tension < .14 || context.currentTime < nextCreak) return;
      const [offset, duration] = joints[joint++ % joints.length];
      smooth(jointPan.pan, .59*(cues?.twist ?? 0), .035);
      play(wood, frame, false, .10+.22*tension, offset, duration).playbackRate.value = 1.09-.24*tension-.06*slide;
      nextCreak = context.currentTime + 1.55 - .55*tension;
    },
    surroundings(height, distance, speed, cockpit, boatRange, boatSpeed, boatSide, wet, rain, sink, cues, sample, departure) {
      if (rain && !rainRequested) load('rain');
      rainRequested = rain;
      const racing=sample.courseId && sample.watts!=null;
      const rush = clamp(speed/(racing ? 10 : 14),0,1);
      const breeze = clamp((sample.headwind ?? 0)/2,0,1);
      if (rain) {
        const {level, cutoff} = drizzleMix(speed, cockpit, wet, context.currentTime);
        smooth(drizzle.gain, level, .36);
        smooth(rainFilter.frequency, cutoff, .25);
      } else smooth(drizzle.gain, 0, .08);
      const throttle = clamp(boatSpeed / 8, 0, 1);
      // Follow the moving listener so boarding the chase boat swells into its close engine sound.
      const proximity = 1 / (1 + boatRange / 18);
      const engineGain = (0.72 + 0.28 * throttle) * proximity;
      // Keep the engine centred when the listener is on the chase boat.
      smooth(boatPan.pan, Math.round(82 * boatSide * clamp(boatRange / 5, 0, 1)) / 100, .12);
      const proximityCue = cues?.skim ?? clamp(1-height/2.2,0,1)*rush;
      const {surface:skim,draft,cross,gust,pan} = lakeAirMix(sample,speed,proximityCue,wet);
      const dive = clamp(sink/2.5,0,1);
      const clock = sample.t ?? context.currentTime;
      const sweep = Math.sin(clock*3.4)+.5*Math.sin(clock*7.13);
      const drift = cues?.drift ?? 0;
      const drive = departure?.drive ?? 0;
      const release = departure?.air ?? 0;
      const rushGain = .078*drive*drive + .106*release;
      const separation = (cues?.buffet ?? 0)*(cues?.flutter ?? 1);
      for (const {side,filter,input} of edges) {
        const near = skim*(.86+.14*Math.sin(clock*(3.4+side)+side));
        const pressure = cues?.pressure ?? 0;
        const lift = cues?.pull ?? 0;
        const air = gust*(1+side*cross)+.056*Math.abs(lift)+.043*pressure+.06*dive*pressure+.105*separation+ rushGain;
        const level = cockpit && !wet ? air*(1+side*drift*.34)+.155*near : 0;
        smooth(input.gain,level,.085);
        if(level) smooth(filter.frequency,Math.max(180,
          (520+910*drive+1440*release-300*lift+880*pressure+1950*near+740*draft+side*drift*280)*(1-.43*separation)),.08);
      }
      smooth(pass.pan,clamp(.06*sweep+.24*drift+pan,-1,1),.16);
      smooth(slip.frequency,1200+1300*rush+1120*skim+620*draft+240*sweep+780*drive,.09);
      smooth(wash.gain,wet ? 0 : (rush*(.04+.22*dive+.43*skim)+gust)*(.86+.21*sweep)+rushGain*(cockpit?.54:.92),.1);
      smooth(windFilter.frequency, 530 + 1050*dive + 100 * Math.round(40*rush*rush + 19*skim + breeze*13), .14);
      level(motor, engineGain * (1.35 + 1.05 * proximity));
      const rate = Math.round(88 + 14 * throttle) / 100;
      if (outboard && rate !== lastRate) {
        outboard.playbackRate.setTargetAtTime(rate, context.currentTime, .16);
        lastRate = rate;
      }
      level(shore, (wet ? .54 : .39) / (1 + Math.max(0,height) / 9 + distance / 145));
      level(wind, wet ? 0 : (rain ? .72 : 1) * Math.round(clamp(speed / (racing ? 10 : 13), 0, 1) ** 2 * (cockpit ? 23 + skim*12 + 6*dive : 14 + 4*dive)) / 100);
    },
    drive(sample, range, moving, aircraftId) {
      if (sample.rpm > 0 && moving) pedalSound ??= createPedalSound(context, ambience);
      pedalSound?.(moving ? sample.rpm ?? 0 : 0, moving && !sample.recovering ? sample.watts ?? 0 : 0,
        range, sample.cadence, sample.reserve, aircraftId);
    },
    footfall(side, contact, view, drive) {
      const buffer = recordings.get('deck-run');
      if (!buffer) return;
      // Eight different shoe contacts cut from one run, 320 ms per contact.
      const clip = (contact + (side + 1) * 3) % 8;
      const distanceGain = view === 'boat' ? 0.16 : view === 'pilot' ? 1 : 0.58;
      const volume = (side === 0 ? .72 : .25) * distanceGain * (.88 + .35*drive);
      play(buffer, runners[side + 1], false, volume, clip * .32, .32).playbackRate.value = .81 + clip*.015 + .27*drive;
    },
    splash({power,offset}) {
      // Foam spreads out after the short bow slap. Decay the brighter
      // droplets before the broader rush, even on slow display frames.
      const now = context.currentTime;
      tailPlaying=true;
      const tail = sprayTail.gain, colour = waterReturn.frequency;
      tail.cancelScheduledValues(now);
      colour.cancelScheduledValues(now);
      tail.setValueAtTime(0,now);
      tail.linearRampToValueAtTime(.11+.14*power,now+.29);
      tail.setTargetAtTime(0,now+.48,.48+.29*power);
      colour.setValueAtTime(2160+1600*power,now);
      colour.exponentialRampToValueAtTime(540,now+1.91);
      const water = recordings.get('splash');
      if (!water) return;
      const pan = context.createStereoPanner();
      pan.pan.value = offset*.74;
      pan.connect(ambience);
      const hit=play(water,pan,false,.48+.36*power);
      hit.playbackRate.value=1.12-.21*power;
      hit.addEventListener('ended',()=>pan.disconnect(),{once:true});
    },
    pulse(hz, alert) {
      const signal = context.createOscillator();
      const envelope = gain(instruments);
      const now = context.currentTime;
      signal.frequency.value = hz;
      envelope.gain.setValueAtTime(0, now);
      envelope.gain.linearRampToValueAtTime(alert ? .066 : .049, now + .012);
      if (alert) envelope.gain.linearRampToValueAtTime(.046,now+.065);
      envelope.gain.linearRampToValueAtTime(0, now + 0.093);
      signal.connect(envelope);
      signal.onended = () => { signal.disconnect(); envelope.disconnect(); };
      signal.start(now);
      signal.stop(now + 0.094);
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

  let context, mix, phase, aircraftId, lastPulse = -Infinity;
  function available() {
    return !document.hidden && !dialog.open;
  }
  function gates(cockpit) {
    const audible = available() && AUDIBLE_PHASES.has(phase);
    const flying = cockpit && phase === 'glide';
    mix?.enable(audible && environment.checked, audible && flying && instrument.checked, phase === 'run' || phase === 'transfer', flying);
  }
  function unlock() {
    if (!Audio || (!environment.checked && !instrument.checked)) return;
    context ??= new Audio();
    mix ??= mixer(context);
    if (context.state !== 'running') context.resume().catch(() => {});
    if (environment.checked) mix.prepareAmbience();
  }
  document.addEventListener('click', event => {
    if (event.target.closest(flightAudioTriggers)) unlock();
  }, true);
  for (const type of ['pointerup','keydown']) document.addEventListener(type, () => {
    if (context && context.state !== 'running') unlock();
  }, true);
  for (const control of [instrument, environment]) control.onchange = () => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ instrument: instrument.checked, environment: environment.checked }));
    } catch { /* Settings still apply for this visit. */ }
    unlock();
    gates(document.body.dataset.camera === 'pilot');
  };
  // Runner contacts arrive during the simulation tick, just before the
  // current phase and camera reach the mixer. Consume them on this frame.
  const contacts = new Map();
  const silence = () => { contacts.clear(); mix?.enable(false, false); lastPulse = -Infinity; };
  document.addEventListener('visibilitychange', silence);
  window.addEventListener('pagehide', silence);
  new MutationObserver(() => { if (dialog.open) silence(); }).observe(dialog, { attributes: true, attributeFilter: ['open'] });

  return {
    silence,
    selectAircraft(id) { aircraftId = id; },
    update(nextPhase, sample, reading, view, boatRange, boatSpeed, aircraftRange = 0, boatSide = 0, rain = false, cues, departure) {
      const cockpit = view === 'pilot';
      if (nextPhase === 'setup' && view === 'boat') nextPhase = 'align';
      if (phase !== nextPhase) lastPulse = -Infinity;
      phase = nextPhase;
      gates(cockpit);
      if (!sample || !available() || !AUDIBLE_PHASES.has(phase) || context?.state !== 'running') {
        contacts.clear();
        return;
      }
      if (phase === 'run' && environment.checked && contacts.size) {
        for (const [side, contact] of contacts) mix.footfall(side,contact,view,departure?.drive ?? 0);
      }
      contacts.clear();
      if (environment.checked) {
        if (phase === 'transfer') mix.carry();
        if (cockpit && phase === 'glide') mix.airframe(sample,cues);
        mix.drive(sample, aircraftRange, phase === 'run' || phase === 'glide' || phase === 'countdown', aircraftId);
        mix.surroundings(sample.bottomHeight, sample.distance ?? 0, reading.airspeed, cockpit, boatRange, boatSpeed, boatSide, phase === 'landing' || phase === 'result', rain, -(sample.verticalSpeed ?? 0),cues,sample,departure);
      }
      if (phase === 'glide' && cockpit && instrument.checked) {
        const cue = instrumentCue(reading,sample.t);
        if (cue && (sample.t < lastPulse || sample.t - lastPulse >= cue[1])) {
          mix.pulse(cue[0],reading.low || reading.stall);
          lastPulse = sample.t;
        }
      } else lastPulse = -Infinity;
    },
    step(side, contact) { contacts.set(side, contact); },
    splash(impact) {
      if (available() && environment.checked && context?.state === 'running')
        mix.splash(impact);
    },
  };
}
