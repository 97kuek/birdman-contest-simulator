import { MAX_LAUNCH_HEADING_DEGREES, WATER_RUNOUT_SECONDS } from '../domain/flight.js';
import { setupCompetition } from './competition.js';
import { WEATHER } from '../domain/weather.js';
import { navigation, reserveCapacityJ } from '../domain/ren-practice.js';
import { createRaceCommentary } from '../application/race-commentary.js';
import { launchCue, spinCue } from '../application/launch-sequence.js';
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
const CONTACT_RATE = .05;
const GO_CAPTION_SECONDS = 0.65;
const SHORE_CHECK_SECONDS = 0.25;
const RULING_CAMERA_DELAY_MS = 800;
const RULING_REVEAL_MS = 2700;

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
  selectAircraft, setLaunchState, workshop,
  crewTime,
  crewAnswer,
  distanceToBoat,
  makeTrail,
  setView,
  view,
  startLandingCamera,
  sceneSeconds, flightClock,
  playSplash,
}) {
  const weatherControls = document.querySelectorAll('input[name="period"],input[name="difficulty"]');
  const competition = setupCompetition();
  const records = new FlightRecords(() => window.localStorage);
  const renderWind = (s) => updateWindMeter(visibleWeather(), s);
  let screen = 'setup';
  let showTips = true;
  try { showTips = !localStorage.getItem('glide.controls.seen'); } catch { /* Session only */ }
  let countdown, active, landing, ruling, review, finishRun, quickRetry;
  // The session owns the history. Only the displayed attempt owns a GPU trail.
  let transfer;
  let trail, resultRecord, waterRun, atWater = false;
  const captions = setupCaptions();
  const advanceToInputTime = () => tick(flightClock.now());
  const pedals = bindPedalControls(advanceToInputTime);
  const releaseWaveTimes = new WeakMap();
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  function stage(name) {
    if (screen !== name && motion.matches && ['setup', 'align', 'replay'].includes(name)) {
      // Mask the cut between the wide and cockpit cameras without delaying input.
      $('canvas-host').animate([
        { opacity: .5, scale: name === 'setup' ? '1.04' : '1.018' },
        { opacity: 1, scale: 1 },
      ], { duration: 340, easing: 'cubic-bezier(.2,.7,.2,1)' });
    }
    stopHeading();
    if (name !== 'flight' && name !== 'countdown') tilt.end();
    if (name !== 'transfer') {
      transfer = null;
      document.body.removeAttribute('data-transport');
    }
    screen = name;
    // Keep calibration directly accessible before launch, then inside the pause menu.
    const dock = $('tilt-dock');
    if (name === 'align') $('align-panel').after(dock);
    else $('pilot-options').append(dock);
    competition.stage(name);
    if (name !== 'setup') $('conditions').open = false;
    if (name !== 'setup') $('loading').hidden = true;
    if (name !== 'flight') pedals.setActive(false);
    document.body.dataset.stage = screen;
    $('flight-settings').hidden = name !== 'setup';
    $('comparison').hidden = name !== 'result';
    $('replay-panel').hidden = name !== 'replay';
    $('align-panel').hidden = name !== 'align';
    $('pilot-guide').hidden = !showTips || session.aircraftId === 'ren';
    $('launch-call').hidden = name !== 'countdown';
    $('wind-meter').hidden = !['align', 'countdown', 'flight', 'replay'].includes(name);
    if (skipTransport) skipTransport.hidden = name !== 'transfer';
    $('flight-action').hidden = !['transfer','align', 'countdown', 'flight'].includes(name);
    $('flight-action').textContent = name === 'flight' ? '飛行をやめる' : '機体選択に戻る';
    $('previous-result').hidden = competition.courseSelected || !session.latest;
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
    updateHeading();
  }
  function updateHeading() {
    const angle = session.launch.direction;
    const degrees = Math.abs(angle).toFixed(1);
    const label = degrees === '0.0' ? '0°' : (angle < 0 ? '左 ' : '右 ') + degrees + '°';
    $('heading-value').textContent = label;
    $('align-panel').style.setProperty('--nose', (50 + angle * 50 / MAX_LAUNCH_HEADING_DEGREES) + '%');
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
      trail.hide();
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
    setView('aircraft');
    stage('replay');
    replay.open(resultRecord, records.forRun(resultRecord.summary)?.review);
  };

  function showResult({ summary, run }) {
    announceResult({ kind: 'scored', run: summary, score: records.forRun(summary), replayAvailable: Boolean(run) });
  }
  function announceResult(outcome) {
    showRecordBoard(outcome);
    competition.result(outcome.kind, outcome.frame);
    stage('result');
    $('result-heading').focus({ preventScroll: true });
  }
  function resetAttempt() {
    trail?.dispose();
    trail = resultRecord = waterRun = active = countdown = ruling = landing = finishRun = null;
    atWater = false;
    clearInput();
    captions.clear();
    aircraftPose.placeOnDeck(session.launch, session.onDeck);
  }
  function prepare() {
    resetAttempt();
    crewAnswer('', 0);
    stage('setup');
    setView('aircraft');
    document.querySelector('.setup-title').focus({ preventScroll: true });
  }
  $('previous-result').onclick = () => {
    const saved = session.latest;
    if (saved.run) {
      resultRecord = saved;
      trail = makeTrail(saved.run, trialColor(saved.number));
      trail.hide();
      aircraftPose.pose(session.waterPose(saved.run, WATER_RUNOUT_SECONDS));
      atWater = true;
      crewTime(Infinity);
    }
    showResult(saved);
    if (saved.run) setView('boat');
  };
  $('return-to-setup').onclick = $('flight-action').onclick = prepare;
  $('retry').onclick = () => aim(competition.courseSelected);
  $('next-course').onclick = () => {
    if (!competition.advance()) {
      prepare();
      $('pick-course').click();
      return;
    }
    session.select(selectedWeather(), 0);
    forecast();
    aim();
  };
  function aim(retry = false) {
    const moving = workshop && screen === 'setup' && motion.matches && session.aircraftId !== 'ren';
    quickRetry = retry === true || (workshop && session.aircraftId !== 'ren');
    if (moving) {
      transfer = {seconds:0,last:flightClock.now()};
      $('canvas-host').style.setProperty('--boarding',0);
      document.body.setAttribute('data-transport','');
    }
    tilt.prepare();
    competition.begin(session);
    resetAttempt();
    updateHeading();
    stage(moving ? 'transfer' : 'align');
    setView('pilot');
    renderWind(session.onDeck);
    $('viewer').focus({ preventScroll: true });
  }
  const skipTransport = workshop && document.createElement('button');
  if (skipTransport) {
    skipTransport.id = 'skip-transport';
    skipTransport.textContent = '搬入をスキップ';
    skipTransport.onclick = finishTransfer;
    $('viewer').append(skipTransport);
  }
  function finishTransfer() {
    if (screen !== 'transfer') return;
    stage('align');
    setView('pilot');
    updateHeading();
    renderWind(session.onDeck);
    $('viewer').focus({ preventScroll:true });
  }
  function confirmHeading() {
    if (screen !== 'align') return;
    advanceHeading(flightClock.now());
    beginCountdown();
  }
  function beginCountdown() {
    document.dispatchEvent(new Event('flight-confirm'));
    tilt.calibrate();
    countdown = { seconds: quickRetry ? spinCue : 0, last: flightClock.now() };
    stage('countdown');
    displayCall(launchCue(countdown.seconds, session.aircraftId));
    $('launch-call').classList.remove('go');
    captions.clear();
    $('viewer').focus({ preventScroll: true });
  }
  $('confirm-heading').onclick = confirmHeading;
  function displayCall(cue) {
    const call = $('launch-call');
    const count = /^[123]$/.test(cue.label);
    if (count && motion.matches) call.style.setProperty('--remaining', Math.max(0, 1 - cue.elapsed) + 'turn');
    if ($('call-text').textContent === cue.label && call.dataset.wing === cue.wing) return;
    if (count || cue.go) {
      document.dispatchEvent(new CustomEvent('start-signal', {detail:cue.go?'go':'count'}));
    }
    call.classList.toggle('counting', count);
    call.dataset.wing = cue.wing;
    $('call-speaker').hidden = !cue.wing;
    const side = cue.wing === 'left' ? '左' : cue.wing === 'right' ? '右' : '';
    $('call-speaker').textContent = side && side + (session.aircraftId === 'qx25' ? '側' : '翼');
    $('call-text').textContent = cue.label;
    if (motion.matches && cue.label && !count) {
      $('call-text').animate([
        { opacity: .3, translate: '0 7px', scale: '.9' },
        { opacity: 1, translate: '0 0', scale: '1.06', offset: .6 },
        { scale: '1' },
      ], { duration: 210, easing: 'ease-out' });
    }
  }
  function start(now, seconds) {
    const attempt = session.startAttempt({ keepHistory: !competition.rings, ringCourse: competition.rings, courseId: competition.course.id });
    active = { attempt, seconds, last: now };
    clearInput();
    trail = makeTrail(null, trialColor(attempt.number));
    active.releaseWaveTime = sceneSeconds() + session.launch.duration - seconds;
    if (!competition.rings) {
      active.commentary = createRaceCommentary(records.bestMetres(session), detail =>
        document.dispatchEvent(new CustomEvent('flight-milestone', {detail})));
    } else active.commentary = createRaceCommentary();
    active.nextShoreCheck = active.nextRadio = active.lastRing = 0;
    stage('flight');
    pedals.setActive(session.aircraftId === 'ren');
    $('viewer').focus({ preventScroll: true });
    advanceFlight(now);
  }
  function finish(run) {
    resultRecord = session.latest;
    records.record(resultRecord.summary, run);
    if (session.aircraftId === 'custom') workshop?.record(resultRecord.summary);
    if (showTips) {
      showTips = false;
      try { localStorage.setItem('glide.controls.seen', '1'); } catch { /* Session only */ }
    }
    trail.extend(run.samples);
    trail.showContact(run);
    beginLanding(run);
  }
  function beginLanding(run, call, outcome = null) {
    trail.hide();
    waterRun = run;
    releaseWaveTimes.set(run, active.releaseWaveTime);
    const last = run.samples.at(-1);
    aircraftPose.pose(last);
    playSplash(last);
    captions.clear();
    active = null;
    atWater = false;
    clearInput();
    stage('landing');
    if (call) captions.show(call, 1800);
    landing = { start: flightClock.now(), outcome, hold: view() === 'pilot' && motion.matches ? .95 : 0 };
    if (landing.hold) {
      $('canvas-host').animate([
        { filter: 'none' }, { filter: 'blur(3px) brightness(1.16)', offset: .73 }, { filter: 'none' },
      ], { duration: 1300, easing: 'linear' });
    }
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
    captions.show(reason === 'structural-failure' ? side + 'が折れた！' : reason === 'platform-contact' ? '機体がプラットフォームに接触！' : '飛行禁止区域に進入', RULING_REVEAL_MS);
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
    const passed = s.courseLeg > active.lastRing;
    if (s.t < active.nextRadio && !passed) return '';
    const target = navigation(s);
    if (!target) return '';
    if (distanceToBoat(s) > 180) return '';
    active.lastRing = s.courseLeg;
    active.nextRadio = s.t + 12;
    if (passed) return '';
    if (s.reserve < reserveCapacityJ * .2) return '脚の余力が少ない。一度ペースを落とそう。';
    const degrees = Math.round(Math.abs(target.correction) * 180 / Math.PI);
    if (degrees > 18) {
      return (target.correction < 0 ? '左' : '右') + 'へ修正';
    }
    return '';
  }
  function tick(now) {
    if (flightClock.paused) return;
    switch (screen) {
      case 'transfer':
        if (advanceTimer(transfer,now) >= 6.5) finishTransfer();
        else $('canvas-host').style.setProperty('--boarding',Math.min(1,transfer.seconds/.45,(6.5-transfer.seconds)/.32));
        return;
      case 'align': return advanceHeading(now);
      case 'countdown': return advanceCountdown(now);
      case 'flight': return advanceFlight(now);
      case 'landing': return advanceLanding(now);
      case 'finish': return advanceFinish(now);
      case 'ruling': return showRuling(now);
      case 'replay': return replay.tick(now);
    }
  }
  function advanceFinish(now) {
    const seconds = (now - finishRun.start) / 1000;
    const { attempt, outcome } = finishRun;
    const sample = attempt.coastAfterFinish(seconds);
    aircraftPose.pose(sample);
    if (!finishRun.moved && (seconds > .95 || sample.bottomHeight < .5)) {
      finishRun.moved = true;
      if (view() === 'pilot') setView('aircraft', true);
    }
    if (seconds < 2.2) return;
    finishRun = null;
    announceResult(outcome);
  }
  function advanceCountdown(now) {
    const cue = launchCue(advanceTimer(countdown, now), session.aircraftId);
    if (session.aircraftId === 'ren') {
      const held = session.onDeckAt(cue.spinSeconds);
      aircraftPose.pose(held);
      crewTime(held.windTime);
      renderWind(held);
    }
    crewAnswer(cue.wing, cue.elapsed);
    displayCall(cue);
    if (cue.go) {
      countdown = null;
      $('launch-call').classList.add('go');
      start(now, cue.elapsed);
    }
  }
  function landingTime(now) {
    const elapsed = Math.max(0, (now - landing.start) / 1000);
    // Share the short slow-motion beat with the boat, waves and spray.
    return elapsed - Math.min(elapsed, landing.hold) * (1 - CONTACT_RATE);
  }
  function advanceLanding(now) {
    const seconds = landingTime(now);
    if (!atWater && seconds >= landing.hold * CONTACT_RATE) {
      atWater = true;
      startLandingCamera();
    }
    aircraftPose.pose(session.waterPose(waterRun, seconds));
    if (seconds < WATER_RUNOUT_SECONDS) return;
    const { outcome } = landing;
    landing = null;
    if (outcome) return announceResult(outcome);
    competition.record(resultRecord.summary.distance, session.launch.direction);
    showResult(resultRecord);
  }
  // Sensor updates can outnumber display frames. Apply the previous tilt
  // until the event without reposing the model or updating the UI.
  function advanceAttempt(now) {
    const elapsed = advanceTimer(active, now);
    return active.attempt.advance(elapsed, pilotInput(), pilotInput(2), pedals.watts);
  }
  function advanceFlight(now) {
    const frame = advanceAttempt(now);
    crewTime(active.seconds);
    if (!active.cheered && active.seconds >= session.launch.duration - 1.3) {
      active.cheered = true;
      document.dispatchEvent(new Event('team-cheer'));
    }
    $('launch-call').hidden = active.seconds >= GO_CAPTION_SECONDS;
    if (competition.rings && ['touchdown', 'release', 'glide'].includes(frame.phase)) {
      const sample = frame.sample ?? frame.run.samples.at(-1);
      const { courseLeg, courseTime, courseMiss } = sample;
      const ghost = competition.update(sample);
      if (ghost) frame.sample = { ...sample, ghost };
      pedals.update(sample.sprint);
      if (frame.run || courseTime != null || courseMiss) {
        if (courseTime != null) competition.record(courseTime, session.launch.direction);
        const outcome = { kind: courseTime != null ? 'rings' : 'miss', frame: {
          count: courseLeg - sample.missed, total: competition.course.gates.length, seconds: courseTime, side: courseMiss,
          missed: sample.missed, elapsed: sample.splits.at(-1)?.elapsed,
          delta: courseTime == null ? null : competition.finish(active.attempt.samples, sample),
          course: competition.course, centers: sample.centers,
        } };
        if (frame.run) return beginLanding(frame.run, '', outcome);
        trail.hide();
        aircraftPose.pose(sample);
        finishRun = { attempt: active.attempt, start: now, outcome };
        active = null;
        clearInput();
        captions.clear();
        if (motion.matches) stage('finish');
        else {
          finishRun = null;
          announceResult(outcome);
        }
        return;
      }
    }
    if (frame.phase === 'touchdown') return finish(frame.run);
    if (['disqualified', 'structural-failure', 'platform-contact'].includes(frame.phase)) {
      return stopAttempt(frame.sample, now, frame.phase);
    }
    const s = frame.sample;
    if (frame.phase === 'release' || frame.phase === 'glide') {
      trail.extend(active.attempt.samples);
      if (!active.airborne) {
        active.airborne = true;
        document.dispatchEvent(new Event('liftoff'));
      }
      if (s.t >= active.nextShoreCheck) {
        active.shoreAhead = session.shoreAhead(s);
        active.nextShoreCheck = s.t + SHORE_CHECK_SECONDS;
      }
      // Announce the projected tail distance used by the final score, not CG distance.
      const distance = s.tailDistance ?? s.distance;
      const call = active.commentary.airborne({ t:s.t, distance }, active.shoreAhead);
      const radio = competition.rings && !active.shoreAhead && boatAdvice(s);
      if (radio) captions.show(radio, 2200, '伴走艇');
      else if (call && (active.shoreAhead || !competition.rings)) captions.show(call, active.shoreAhead ? 6500 : 3000);
    }
    aircraftPose.pose(s);
    renderWind(s);
  }
  aircraftPose.placeOnDeck(session.launch, session.onDeck);
  function forecast() {
    competition.configure(session);
    workshop?.show(session.aircraftId === 'custom', selectedWeather());
    const weather = WEATHER[selectedWeather()];
    const level = weather.label.split('・')[1];
    $('wind-summary').textContent = (weather.period === 'day' ? '昼' : '夜') + '・' + level;
    $('previous-result').hidden = competition.courseSelected || !session.latest;
  }
  $('pick-course').onchange = () => {
    forecast();
    aircraftPose.placeOnDeck(session.launch, session.onDeck);
  };
  forecast();
  function changeConditions(direction = session.launch.direction) {
    session.select(selectedWeather(), direction);
    const preview = session.onDeck;
    renderWind(preview);
    aircraftPose.placeOnDeck(session.launch, preview);
    $('previous-result').hidden = competition.courseSelected || !session.latest;
  }
  for (const control of weatherControls) {
    control.addEventListener('change', () => { changeConditions(); forecast(); });
  }
  function visibleWeather() {
    return resultRecord?.run.weather ?? session.weather;
  }
  bindAircraftPicker(session.aircraftId, () => screen === 'setup', async id => {
    const loading = $('loading');
    const name = aircraftCards[id].name;
    $('previous-result').disabled = true;
    setLaunchState(name);
    loading.hidden = true;
    try {
      const entry = await selectAircraft(id);
      $('conditions').open = false;
      ({ session, aircraftPose } = entry);
      forecast();
      changeConditions();
      if (view() === 'aircraft') setView('aircraft');
      return true;
    } catch (error) {
      console.error(error);
      loading.textContent = name + 'を読み込めませんでした。もう一度機体を選んでください。';
      loading.hidden = false;
      return false;
    } finally {
      $('previous-result').disabled = false;
      setLaunchState();
    }
  });
  workshop?.onFly(async design => {
    const direction = session.launch.direction;
    ({ session, aircraftPose } = await selectAircraft('custom', design));
    changeConditions(direction);
    forecast();
    prepare();
    aim();
  });
  setLaunchState();
  stage('setup');
  return {
    tick, aim,
    get transportTime() { return transfer?.seconds; },
    suspendInput() { releaseInput(); captions.clear(); },
    get showFlag() { return screen === 'align' || screen === 'countdown' || (active && !active.airborne); },
    get motionRate() {
      if (flightClock.paused) return 0;
      if (review) return replay.motionRate;
      return active || countdown || landing || finishRun || ruling?.wreckAt ? 1 : 0;
    },
    get selectedCourse() { return competition.courseSelected ? competition.course.id : null; },
    get courseId() { return competition.course.id; },
    get ringLeg() {
      if (finishRun) return aircraftPose.sample.courseLeg;
      if (!competition.courseSelected || !['setup','align','countdown','flight'].includes(screen)) return null;
      return active ? aircraftPose.sample?.courseLeg ?? 0 : 0;
    },
    get soundPhase() {
      if (flightClock.paused) return 'paused';
      if (review) return replay.playing ? (replay.time < resultRecord.run.duration ? 'glide' : 'landing') : 'paused';
      if (finishRun) return 'glide';
      if (active) return active.airborne ? 'glide' : 'run';
      return screen;
    },
    get weather() {
      return visibleWeather();
    },
    get cameraAtWater() {
      return (review ? replay.time >= resultRecord.run.duration : atWater);
    },
    boatRoute(now) {
      if (finishRun) return { samples:finishRun.attempt.samples, time:aircraftPose.sample.t };
      if (ruling) return { samples: ruling.samples, time: ruling.stopTime + (now - ruling.start) / 1000, stopTime: ruling.stopTime };
      if (active) return { samples: active.attempt.samples, time: active.seconds - session.launch.duration };
      const run = waterRun ?? resultRecord?.run;
      if (!run) return {};
      const time = review ? replay.time : run.duration + (landing ? landingTime(now) : WATER_RUNOUT_SECONDS);
      return { samples: run.samples, time, stopTime: run.duration };
    },
    surfaceTime(windTime) {
      if (active || review || ruling) return windTime;
      const run = waterRun ?? resultRecord?.run;
      if (!run) return sceneSeconds();
      const release = releaseWaveTimes.get(run);
      const elapsed = landing ? run.duration + landingTime(flightClock.now()) : sceneSeconds() - release;
      return elapsed + (run.launch.windTimeOffset ?? 0);
    },
    waveTime() {
      if (review) return releaseWaveTimes.get(resultRecord.run) + replay.time;
      if (landing) return releaseWaveTimes.get(waterRun) + waterRun.duration + landingTime(flightClock.now());
      if (active) return active.releaseWaveTime + active.seconds - session.launch.duration;
      return sceneSeconds();
    },
    get contactRun() {
      return landing ? waterRun : review ? resultRecord.run : undefined;
    },
    contactAge(now) {
      if (landing) return landingTime(now);
      if (review) return replay.time - resultRecord.run.duration;
      return -1;
    },
  };
}
