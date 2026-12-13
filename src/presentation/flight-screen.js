import { MAX_LAUNCH_HEADING_DEGREES, WATER_RUNOUT_SECONDS } from '../domain/flight.js';
import { shouldCallForLanding } from '../domain/runway-support.js';
import { navigation, reserveCapacityJ } from '../domain/ren-practice.js';
import { createRaceCommentary } from '../application/race-commentary.js';
import { launchCue } from '../application/launch-sequence.js';
import { FlightRecords } from '../application/flight-records.js';
import { showRecordBoard } from './record-board.js';
import { byId as $ } from './dom.js';
import { setupCaptions } from './captions.js';
import { setupReplay } from './replay.js';
import { bindPedalControls } from './pedal-controls.js';
import { bindPilotControls } from './pilot-controls.js';
import { aircraftCards, bindAircraftPicker } from './aircraft-picker.js';
import { updateWindMeter } from './wind-meter.js';

const colors = ['#b7441c', '#65489b', '#217547', '#bd3468', '#0567a5'];
const trialColor = (number) => colors[(number - 1) % colors.length];
const GO_CAPTION_SECONDS = 0.65;
const LANDING_CAMERA_DELAY_SECONDS = 2.5;
const SHORE_CHECK_SECONDS = 0.25;
const RULING_CAMERA_DELAY_MS = 800;
const RULING_REVEAL_MS = 2700;
const RECORD_REVEAL_DELAY_MS = 3500;

// Input events can arrive between animation frames. Never advance twice for the same interval.
function advanceTimer(timer, now) {
  timer.seconds += Math.max(0, now - timer.last) / 1000;
  timer.last = Math.max(now, timer.last);
  return timer.seconds;
}

export function selectedWeather() {
  const choice = name => document.querySelector('input[name="' + name + '"]:checked').value;
  return choice('period') + '-' + choice('difficulty');
}

export function setupTrials({
  session,
  aircraftPose,
  selectAircraft, loadField, useField, drawWindOffset,
  crewTime,
  crewAnswer,
  distanceToBoat,
  makeTrail,
  setView,
  view,
  startLandingCamera,
  sceneSeconds, flightClock,
  playSplash, soundHorn,
}) {
  const weatherControls = document.querySelectorAll('input[name="period"],input[name="difficulty"]');
  const records = new FlightRecords(() => window.localStorage);
  const renderWind = (s) => updateWindMeter(visibleWeather(), s);
  let screen = 'setup', loadVersion = 0;
  let field, runway, runwayWeather;
  let countdown, active, landing, ruling, review;
  // The session owns the history. Only the displayed attempt owns a GPU trail.
  let trail, resultRecord, atWater = false;
  const captions = setupCaptions();
  const advanceToInputTime = () => tick(flightClock.now());
  const pedals = bindPedalControls(advanceToInputTime);
  const releaseWaveTimes = new WeakMap();
  function stage(name) {
    stopHeading();
    if (name !== 'flight' && name !== 'countdown') tilt.end();
    screen = name;
    if (name !== 'setup') $('loading').hidden = true;
    if (name !== 'flight') pedals.setActive(false);
    document.body.dataset.stage = screen;
    $('flight-settings').hidden = name !== 'setup';
    $('comparison').hidden = name !== 'result';
    $('replay-panel').hidden = name !== 'replay';
    $('align-panel').hidden = name !== 'align';
    $('launch-call').hidden = name !== 'countdown';
    $('wind-meter').hidden = !['align', 'countdown', 'flight', 'replay'].includes(name);
    $('flight-action').hidden = !(['align', 'countdown', 'flight'].includes(name) || (name === 'result' && resultRecord));
    $('flight-action').textContent = name === 'flight' ? '飛行を中断' : '準備に戻る';
    $('previous-result').hidden = Boolean(field) || !session.latest;
  }
  const { tilt, pilotInput, clearInput, releaseInput, advanceHeading, stopHeading } = bindPilotControls({
    readTime: flightClock.now,
    isFlying: () => !flightClock.paused && Boolean(active),
    isAiming: () => !flightClock.paused && screen === 'align',
    view,
    readHeading: () => session.launch.direction,
    setHeading,
    confirmHeading,
    advanceToInputTime,
    advanceToTiltTime: () => advanceAttempt(flightClock.now()),
  });
  function setHeading(value) {
    const angle = Math.max(-MAX_LAUNCH_HEADING_DEGREES, Math.min(MAX_LAUNCH_HEADING_DEGREES, value));
    if (angle === session.launch.direction) return;
    changeConditions(angle);
    $('direction-left').disabled = session.launch.direction === -MAX_LAUNCH_HEADING_DEGREES;
    $('direction-right').disabled = session.launch.direction === MAX_LAUNCH_HEADING_DEGREES;
  }
  const replay = setupReplay({
    readTime: flightClock.now,
    playSplash,
    showPose(s, afterContact) {
      const { run } = resultRecord;
      if (afterContact > 0) s = session.waterPose(run, afterContact);
      aircraftPose.pose(s);
      trail.replayTo(run, s.t);
      renderWind(s);
    },
    onClose() {
      const prior = review;
      trail.showContact(resultRecord.run);
      aircraftPose.pose(prior.pose);
      review = null;
      stage('result');
      setView(prior.view);
      $('result-replay').focus({ preventScroll: true });
    },
  });
  $('result-replay').onclick = () => {
    if (!resultRecord || review) return;
    captions.clear();
    review = { pose: aircraftPose.sample, view: view() };
    setView('pilot');
    stage('replay');
    replay.open(resultRecord);
  };

  function showResult({ summary, run }) {
    announceResult({ kind: 'scored', run: summary, score: records.forRun(summary), replayAvailable: Boolean(run) });
  }
  function announceResult(outcome) {
    showRecordBoard(outcome);
    stage('result');
    $('result-heading').focus({ preventScroll: true });
  }
  function resetAttempt() {
    trail?.dispose();
    trail = resultRecord = active = countdown = ruling = null;
    atWater = false;
    clearInput();
    captions.clear();
    if (field) resetRunway();
    else aircraftPose.placeOnDeck(session.launch, session.onDeck);
  }
  function prepare() {
    resetAttempt();
    if (!field) crewAnswer('', 0);
    setView('aircraft');
    stage('setup');
    document.querySelector('.setup-title').focus({ preventScroll: true });
  }
  $('previous-result').onclick = () => {
    const saved = session.latest;
    if (saved.run) {
      resultRecord = saved;
      trail = makeTrail(saved.run, trialColor(saved.number));
      aircraftPose.pose(session.waterPose(saved.run, WATER_RUNOUT_SECONDS));
      atWater = true;
      crewTime(Infinity);
    }
    showResult(saved);
    if (saved.run) setView('boat');
  };
  $('return-to-setup').onclick = $('flight-action').onclick = prepare;
  $('retry').onclick = $('launch').onclick = aim;
  function aim() {
    tilt.prepare();
    if (!field) session.prepareAttempt();
    resetAttempt();
    if (field) {
      beginCountdown();
      setView(view());
      updateWindMeter(runwayWeather, runway.onGround);
      return;
    }
    stage('align');
    setView('pilot');
    renderWind(session.onDeck);
    $('viewer').focus({ preventScroll: true });
  }
  function confirmHeading() {
    if (screen !== 'align') return;
    advanceHeading(flightClock.now());
    beginCountdown();
  }
  function beginCountdown() {
    tilt.calibrate();
    countdown = { seconds: 0, last: flightClock.now() };
    stage('countdown');
    displayCall(launchCue(0, session.aircraftId));
    $('launch-call').classList.remove('go');
    captions.clear();
    $('viewer').focus({ preventScroll: true });
  }
  $('confirm-heading').onclick = confirmHeading;
  function displayCall(cue) {
    const call = $('launch-call');
    if ($('call-text').textContent === cue.label && call.dataset.wing === cue.wing) return;
    call.dataset.wing = cue.wing;
    $('call-speaker').hidden = !cue.wing;
    const side = cue.wing === 'left' ? '左' : cue.wing === 'right' ? '右' : '';
    $('call-speaker').textContent = side && side + (session.aircraftId === 'qx25' ? '側' : '翼');
    $('call-text').textContent = cue.label;
  }
  function start(now, seconds) {
    const attempt = field ? runway : session.startAttempt();
    active = { attempt, seconds, last: now };
    if (field) {
      active.showCockpitAtLift = view() === 'aircraft';
    } else {
      clearInput();
      trail = makeTrail(null, trialColor(attempt.number));
      active.releaseWaveTime = sceneSeconds() + session.launch.duration - seconds;
      active.commentary = createRaceCommentary(attempt.number, aircraftCards[session.aircraftId].name);
      active.nextShoreCheck = active.nextRadio = active.lastBuoy = 0;
    }
    stage('flight');
    pedals.setActive(session.aircraftId === 'ren', field ? 300 : undefined);
    if (!field) $('viewer').focus({ preventScroll: true });
    advanceFlight(now);
  }
  function finish(run) {
    resultRecord = session.latest;
    releaseWaveTimes.set(run, active.releaseWaveTime);
    records.record(resultRecord.summary);
    trail.extend(run.samples);
    trail.showContact(run);
    const last = run.samples.at(-1);
    aircraftPose.pose(last);
    playSplash(last);
    const call = active.commentary.landing(run);
    active = null;
    atWater = true;
    clearInput();
    stage('landing');
    captions.show(call, 3200);
    landing = { start: flightClock.now(), boatAt: null };
  }
  function stopAttempt(sample, now, reason) {
    trail.extend([...active.attempt.samples, sample]);
    ruling = {
      wreckAt: reason === 'structural-failure' && session.aircraftId === 'ren' ? active.attempt.wreckAt : null,
      outcome: { kind: reason, side: sample.wing?.failedSide },
      samples: active.attempt.samples, stopTime: sample.t, start: now, cameraMoved: false,
    };
    active = null;
    atWater = false;
    clearInput();
    captions.clear();
    aircraftPose.pose(sample);
    stage('ruling');
    const side = { left: '左の主翼', right: '右の主翼', both: '両翼' }[sample.wing?.failedSide];
    captions.show(reason === 'structural-failure' ? side + 'が折れた！' : reason === 'platform-contact' ? '機体がプラットフォームに接触！' : 'ああ、飛行禁止区域に入った！', RULING_REVEAL_MS);
  }
  function showRuling(now) {
    const elapsed = now - ruling.start;
    const seconds = elapsed / 1000;
    let wreck;
    if (ruling.wreckAt) {
      wreck = ruling.wreckAt(seconds);
      if (wreck.water && !atWater) {
        playSplash(wreck.sample);
        atWater = true;
      }
      aircraftPose.pose(wreck.water ? session.waterPose(wreck.water, seconds + ruling.stopTime - wreck.water.duration) : wreck.sample);
    }
    if (!ruling.cameraMoved && elapsed >= RULING_CAMERA_DELAY_MS) {
      ruling.cameraMoved = true;
      setView('boat');
    }
    // Let the actual water entry play before the result covers any of it.
    if (wreck?.water && seconds + ruling.stopTime - wreck.water.duration < WATER_RUNOUT_SECONDS) return;
    if (elapsed < RULING_REVEAL_MS || (wreck && !wreck.water && !wreck.blocked && elapsed < 10000)) return;
    captions.clear();
    announceResult(ruling.outcome);
  }
  function boatAdvice(s) {
    const passed = s.courseLeg > active.lastBuoy;
    if (s.t < active.nextRadio && !passed) return '';
    const target = navigation(s);
    if (!target && !passed) return '';
    if (distanceToBoat(s) > 180) return '';
    active.lastBuoy = s.courseLeg;
    active.nextRadio = s.t + 10;
    active.radioUntil = s.t + 4.2;
    if (!target) return '3番通過、完走！ ' + s.courseTime.toFixed(1) + '秒。ここからは自由飛行です。';
    if (passed) return 'ブイ通過！ 次は' + target.number + '番、' + Math.round(target.metres) + 'メートル。';
    if (s.reserve < reserveCapacityJ * .2) return '脚の余力が少ない。一度ペースを落とそう。';
    const degrees = Math.round(Math.abs(target.correction) * 180 / Math.PI);
    if (degrees > 12) {
      const drift = Math.atan2(Math.sin(s.track - s.heading), Math.cos(s.track - s.heading));
      const lead = Math.abs(drift) > .12 ? (drift < 0 ? '左' : '右') + 'に流れてる。' : '';
      return lead + target.number + '番は進行方向の' + (target.correction < 0 ? '左' : '右') + degrees + '度。';
    }
    return target.number + '番まで' + Math.round(target.metres) + 'メートル、その進路で。';
  }
  function flyRunway(frame) {
    const flight = active;
    field.pose(frame.sample, frame.phase, flight.seconds);
    updateWindMeter(runwayWeather, frame.sample);
    const onApproach = frame.phase === 'flight' || frame.phase === 'rollout';
    if (onApproach && frame.sample.liftOffAt != null && flight.liftCallAt == null) {
      flight.liftCallAt = flight.seconds;
      if (frame.phase === 'flight' && flight.showCockpitAtLift) setView('pilot');
      captions.show('浮いた！', 2000, 'フォロワー');
    } else if (onApproach && field.wingFollowersReleased && !flight.releaseCalled && !flight.landingCalled &&
               flight.seconds - flight.liftCallAt >= .75) {
      flight.releaseCalled = true;
      captions.show('離した！', 2000, 'フォロワー');
    }
    if (frame.phase === 'flight' && !flight.landingCalled &&
        shouldCallForLanding(frame.sample, field.facility.userData.runway.length)) {
      flight.landingCalled = true;
      soundHorn();
      captions.show('減速ー！', 4200, '追走車・設計者');
    }
    if (frame.phase === flight.phase) return;
    flight.phase = frame.phase;
    if (frame.phase === 'rollout') {
      pedals.setActive(false);
    } else if (frame.phase === 'landed' || frame.phase === 'aborted') {
      active = null;
      clearInput();
      captions.clear();
      announceResult({ kind: frame.phase, frame });
    }
  }
  function tick(now) {
    if (flightClock.paused) return;
    switch (screen) {
      case 'align': return advanceHeading(now);
      case 'countdown': return advanceCountdown(now);
      case 'flight': return advanceFlight(now);
      case 'landing': return advanceLanding(now);
      case 'ruling': return showRuling(now);
      case 'replay': return replay.tick(now);
    }
  }
  function advanceCountdown(now) {
    const cue = launchCue(advanceTimer(countdown, now), session.aircraftId);
    if (field) {
      const held = runway.onGroundAt(cue.spinSeconds);
      field.pose(held, 'countdown', 0);
      updateWindMeter(runwayWeather, held);
      field.answer(cue.wing, cue.elapsed);
    } else {
      if (session.aircraftId === 'ren') {
        const held = session.onDeckAt(cue.spinSeconds);
        aircraftPose.pose(held);
        crewTime(held.windTime);
        renderWind(held);
      }
      crewAnswer(cue.wing, cue.elapsed);
    }
    displayCall(cue);
    if (cue.go) {
      countdown = null;
      $('launch-call').classList.add('go');
      start(now, cue.elapsed);
    }
  }
  function advanceLanding(now) {
    const seconds = (now - landing.start) / 1000;
    aircraftPose.pose(session.waterPose(resultRecord.run, seconds));
    if (seconds >= LANDING_CAMERA_DELAY_SECONDS && landing.boatAt === null) {
      startLandingCamera();
      landing.boatAt = now;
    }
    if (landing.boatAt === null || now - landing.boatAt < RECORD_REVEAL_DELAY_MS) return;
    landing = null;
    showResult(resultRecord);
  }
  // Sensor updates can outnumber display frames. Apply the previous tilt
  // until the event without reposing the model or updating the UI.
  function advanceAttempt(now) {
    return active.attempt.advance(advanceTimer(active, now), pilotInput(), pilotInput(2), pedals.watts);
  }
  function advanceFlight(now) {
    const frame = advanceAttempt(now);
    if (!field) crewTime(active.seconds);
    $('launch-call').hidden = active.seconds >= GO_CAPTION_SECONDS;
    if (field) return flyRunway(frame);
    if (frame.phase === 'touchdown') return finish(frame.run);
    if (['disqualified', 'structural-failure', 'platform-contact'].includes(frame.phase)) {
      return stopAttempt(frame.sample, now, frame.phase);
    }
    const s = frame.sample;
    if (frame.phase === 'release' || frame.phase === 'glide') {
      trail.extend(active.attempt.samples);
      active.airborne = true;
      if (s.t >= active.nextShoreCheck) {
        active.shoreAhead = session.shoreAhead(s);
        active.nextShoreCheck = s.t + SHORE_CHECK_SECONDS;
      }
      const call = active.commentary.airborne(s, active.shoreAhead);
      const radio = session.aircraftId === 'ren' && !active.shoreAhead && boatAdvice(s);
      if (radio) captions.show(radio, 4200, '伴走艇');
      else if (call && (active.shoreAhead || s.t >= (active.radioUntil ?? 0))) captions.show(call, active.shoreAhead ? 6500 : 3000);
    }
    aircraftPose.pose(s);
    renderWind(s);
  }
  aircraftPose.placeOnDeck(session.launch, session.onDeck);
  function resetRunway() {
    runwayWeather = selectedWeather();
    document.body.dataset.period = runwayWeather.split('-')[0];
    field.setWeather(runwayWeather);
    runway = field.trial(runwayWeather, drawWindOffset());
    field.pose(runway.onGround);
    $('previous-result').hidden = true;
  }
  function changeConditions(direction = session.launch.direction) {
    if (field) return resetRunway();
    session.select(selectedWeather(), direction);
    const preview = session.onDeck;
    renderWind(preview);
    aircraftPose.placeOnDeck(session.launch, preview);
    $('previous-result').hidden = !session.latest;
  }
  for (const control of weatherControls) {
    control.addEventListener('change', () => changeConditions());
  }
  function visibleWeather() {
    return resultRecord?.run.weather ?? session.weather;
  }
  const venueControls = [...document.querySelectorAll('input[name="venue"]')];
  function activateVenue(next) {
    field = next;
    const onRunway = Boolean(field);
    const camera = $('observer-camera');
    camera.dataset.view = onRunway ? 'car' : 'boat';
    camera.textContent = onRunway ? '追走車' : 'ボート';
    $('venue-caption').textContent = onRunway ? '静岡・富士川滑空場' : '彦根・松原湖岸';
    $('map-credit').textContent = onRunway ? '写真・標高：国土地理院（加工）' : '地形・写真・水域：国土地理院／国土数値情報';
    $('ambient-description').textContent = onRunway ? 'タイヤの転がる音、追走車のエンジンとクラクション、風切り音' : '波、風切り音、助走、着水、追走艇';
    useField(next);
  }
  $('map-credit').addEventListener('click', () => {
    if (field) $('fujikawa-sources').scrollIntoView({ block: 'start' });
  });
  // A slower venue request must never overwrite a later aircraft or venue choice.
  const loading = $('loading'), venues = $('venue-choices');
  async function loadSelection(name, type, apply) {
    const version = ++loadVersion;
    const current = () => version === loadVersion;
    $('previous-result').disabled = $('launch').disabled = true;
    venues.disabled = type === 'aircraft';
    loading.hidden = !name;
    if (name) loading.textContent = name + 'を読み込み中…';
    try {
      await apply(current);
      if (current()) loading.hidden = true;
      return current();
    } catch (error) {
      if (!current()) return false;
      console.error(error);
      venueControls[field ? 1 : 0].checked = true;
      loading.textContent = name + 'を読み込めませんでした。もう一度' + (type === 'aircraft' ? '機体' : '会場') + 'を選んでください。';
      loading.hidden = false;
      return false;
    } finally {
      if (current()) venues.disabled = $('previous-result').disabled = $('launch').disabled = false;
    }
  }
  function chooseVenue() {
    const useRunway = venueControls.find(option => option.checked).value === 'fujikawa';
    return loadSelection(useRunway ? '富士川滑空場' : '', 'venue', async current => {
      const next = useRunway ? await loadField() : null;
      if (!current()) return;
      activateVenue(next);
      if (field) {
        resetRunway();
        await field.nextFrame();
      } else if (session.weather !== selectedWeather()) changeConditions();
      else {
        aircraftPose.placeOnDeck(session.launch, session.onDeck);
        $('previous-result').hidden = !session.latest;
      }
    });
  }
  for (const control of venueControls) control.onchange = chooseVenue;
  for (const button of document.querySelectorAll('[data-view]')) {
    button.addEventListener('click', () => { if (field && active) active.showCockpitAtLift = false; });
  }
  bindAircraftPicker(session.aircraftId, () => screen === 'setup', id => {
    venueControls[field ? 1 : 0].checked = true;
    return loadSelection(aircraftCards[id].name, 'aircraft', async () => {
      const entry = await selectAircraft(id);
      if (field) activateVenue(null);
      ({ session, aircraftPose } = entry);
      venueControls[0].checked = true;
      venues.hidden = id !== 'ren';
      changeConditions();
    });
  });
  $('launch').disabled = false;
  stage('setup');
  return {
    tick,
    suspendInput() { releaseInput(); captions.clear(); },
    get showFlag() { return screen === 'align' || screen === 'countdown' || (!field && active && !active.airborne); },
    get motionRate() {
      if (flightClock.paused) return 0;
      if (review) return replay.motionRate;
      return active || countdown || landing || ruling?.wreckAt ? 1 : 0;
    },
    get soundPhase() {
      if (field && active) return active.phase === 'flight' ? 'glide' : 'run';
      if (review) return replay.playing ? (replay.time < resultRecord.run.duration ? 'glide' : 'landing') : 'paused';
      if (active) return active.airborne ? 'glide' : 'run';
      return screen;
    },
    get weather() {
      return visibleWeather();
    },
    get cameraAtWater() {
      return !field && (review ? replay.time >= resultRecord.run.duration : atWater);
    },
    boatRoute(now) {
      if (ruling) return { samples: ruling.samples, time: ruling.stopTime + (now - ruling.start) / 1000, stopTime: ruling.stopTime };
      if (active) return { samples: active.attempt.samples, time: active.seconds - session.launch.duration };
      const run = resultRecord?.run;
      if (!run) return {};
      const time = review ? replay.time : run.duration + (landing ? (now - landing.start) / 1000 : WATER_RUNOUT_SECONDS);
      return { samples: run.samples, time, stopTime: run.duration };
    },
    surfaceTime(windTime) {
      if (active || review || ruling) return windTime;
      if (!resultRecord) return sceneSeconds();
      const { run } = resultRecord;
      const release = releaseWaveTimes.get(run);
      const elapsed = landing ? run.duration + (flightClock.now() - landing.start) / 1000 : sceneSeconds() - release;
      return elapsed + (run.launch.windTimeOffset ?? 0);
    },
    waveTime() {
      if (review) return releaseWaveTimes.get(resultRecord.run) + replay.time;
      if (landing) return releaseWaveTimes.get(resultRecord.run) + resultRecord.run.duration + (flightClock.now() - landing.start) / 1000;
      if (active) return active.releaseWaveTime + active.seconds - session.launch.duration;
      return sceneSeconds();
    },
    get contactRun() {
      return landing || review ? resultRecord.run : undefined;
    },
    contactAge(now) {
      if (landing) return Math.max(0, (now - landing.start) / 1000);
      if (review) return replay.time - resultRecord.run.duration;
      return -1;
    },
  };
}
