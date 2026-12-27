import { toCm } from '../application/marks.js';
import { MAX_LAUNCH_HEADING_DEGREES, WATER_RUNOUT_SECONDS } from '../domain/flight.js';
import { cruiseBand } from '../domain/glide-state.js';
import { dailyCourse } from '../domain/glide-rings.js';
import { drawSky } from '../application/forecast.js';
import { setupCompetition } from './competition.js';
import { navigation, reserveCapacityJ } from '../domain/ren-practice.js';
import { createRaceCommentary } from '../application/race-commentary.js';
import { setupLakeGames } from './lake-games.js';
import { glideSkills, flareWindow, skillQuiet } from '../application/glide-skills.js';
import { landingBeat, landingClock } from '../application/lake-games.js';
import { launchCue, retryStart, spinCue, wingShot } from '../application/launch-sequence.js';
import { FlightRecords } from '../application/flight-records.js';
import { decisiveMoment } from '../application/glide-moment.js';
import { replayNote } from './replay-note.js';
import { showRecordBoard } from './record-board.js';
import { byId as $ } from './dom.js';
import { setupCaptions } from './captions.js';
import { setupReplay } from './replay.js';
import { bindPedalControls } from './pedal-controls.js';
import { bindPilotControls, snapHeading } from './pilot-controls.js';
import { aircraftCards, bindAircraftPicker } from './aircraft-picker.js';

const colors = ['#b7441c', '#65489b', '#217547', '#bd3468', '#0567a5'];
const trialColor = (number) => colors[(number - 1) % colors.length];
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

let ringMode = new URLSearchParams(globalThis.location?.search).get('rings') === '1';
let distanceSky = drawSky();
const sky = () => ringMode ? 'day' : distanceSky;
export function selectedWeather() {
  return sky() + '-' + $('difficulty').value;
}

export function setupTrials({
  session,
  aircraftPose,
  selectAircraft, setLaunchState, workshop,
  crewTime,
  crewAnswer,
  distanceToBoat,
  makeTrail, makeDistanceMarks,
  setView,
  view,
  startLandingCamera,
  sceneSeconds, flightClock,
  playSplash, createGlideCourse,
}) {
  const competition = setupCompetition();
  const distanceRecords = new FlightRecords(() => window.localStorage);
  let ringGame, ringRecords, glideCourse, records;
  function selectMode(rings) {
    ringMode = rings;
    if (rings && !ringGame) {
      ringGame = createGlideCourse();
      ringRecords = new FlightRecords(ringGame.storage);
    }
    glideCourse = rings ? ringGame : null;
    records = rings ? ringRecords : distanceRecords;
    document.body.classList.toggle('ring-trial', rings);
    $('mode-rings').checked = rings;
    $('mode-distance').checked = !rings;
  }
  selectMode(ringMode);
  const games = setupLakeGames(distanceRecords, () => {
    changeConditions(0);
    aim(true);
  }, returnToSetup, () => ({ aircraftId:session.aircraftId, weather:session.weather, activity:session.activity }));
  let reaction, distanceMarks, daily, turnNumber = 0;
  let screen = 'setup';
  let countdown, active, landing, ruling, review, finishRun, quickRetry;
  // The session owns the history. Only the displayed attempt owns a GPU trail.
  let transfer;
  let trail, resultRecord, waterRun, atWater = false;
  const captions = setupCaptions();
  const shownControls = new Set();
  function inputMode() {
    return tilt.active ? 'tilt' : globalThis.matchMedia?.('(any-pointer: coarse)').matches ? 'touch' : 'keys';
  }
  function introducePitch() {
    if (competition.rings || view() !== 'pilot') return;
    const mode = inputMode();
    if (!games.match && shownControls.has(mode)) return;
    if (!games.match) shownControls.add(mode);
    active.lesson = !glideCourse && !games.match && session.weather.endsWith('-easy');
    const hint = {keys:'↓ で機首を上げる　↑ で下げる',touch:'指を下に引くと機首が上がる',tilt:'手前に傾けて機首を上げる'};
    captions.show(hint[mode],1700,'','guide');
  }
  const advanceToInputTime = () => tick(flightClock.now());
  const pedals = bindPedalControls(advanceToInputTime);
  const releaseWaveTimes = new WeakMap();
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  function stage(name) {
    const arriving = screen === 'transfer' && name === 'align' && transfer.seconds > 4.48;
    if (arriving) document.body.setAttribute('data-arrival','');
    else document.body.removeAttribute('data-arrival');
    if (!arriving && screen !== name && motion.matches && ['setup', 'align', 'replay'].includes(name)) {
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
    games.stage(name);
    glideCourse?.stage(name, session);
    if (name !== 'result') reaction = null;
    if (name !== 'flight') { distanceMarks?.dispose(); distanceMarks = null; }
    if (name !== 'setup') $('loading').hidden = true;
    if (name !== 'flight') pedals.setActive(false);
    document.body.dataset.stage = screen;
    $('flight-settings').hidden = name !== 'setup';
    $('comparison').hidden = name !== 'result';
    $('replay-panel').hidden = name !== 'replay';
    $('align-panel').hidden = name !== 'align';
    const help = $('flight-help'), menu = $('camera-hud-toggle');
    help.hidden = session.aircraftId === 'ren' || !['align','countdown','flight'].includes(name);
    if (!help.hidden) $('cruise-band').textContent = cruiseBand(session.cruiseSpeed) + ' m/s';
    menu.title = help.hidden ? 'メニュー' : 'メニュー・操作ガイド (H)';
    menu.setAttribute('aria-keyshortcuts',help.hidden ? '' : 'H');
    $('pilot-guide').hidden = session.aircraftId === 'ren';
    $('launch-call').hidden = name !== 'countdown';
    if (skipTransport) skipTransport.hidden = name !== 'transfer';
    $('flight-action').hidden = !['transfer','align', 'countdown', 'flight'].includes(name);
    $('flight-action').textContent = games.match ? '対戦を終了' : name === 'flight' ? '飛行をやめる' : '機体を変更';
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
  const directionControl=$('heading-slider');
  directionControl.min=-MAX_LAUNCH_HEADING_DEGREES;
  directionControl.max=MAX_LAUNCH_HEADING_DEGREES;
  // A few pixels around the centre notch make straight launches repeatable.
  // Arrow buttons and keyboard input retain the full 0.1° resolution.
  directionControl.oninput=()=>{
    if (directionControl.matches(':active')) directionControl.valueAsNumber = snapHeading(directionControl.valueAsNumber);
    setHeading(directionControl.valueAsNumber);
  };
  function setHeading(value) {
    const angle = Math.max(-MAX_LAUNCH_HEADING_DEGREES, Math.min(MAX_LAUNCH_HEADING_DEGREES, value));
    if (angle === session.launch.direction) return;
    changeConditions(angle);
    updateHeading();
  }
  function updateHeading() {
    const angle = session.launch.direction;
    const degrees = Math.abs(angle).toFixed(1);
    const label = degrees === '0.0' ? 'まっすぐ' : (angle < 0 ? '左 ' : '右 ') + degrees + '°';
    $('heading-value').textContent = label;
    directionControl.value=angle;
    directionControl.setAttribute('aria-valuetext',label);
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
      glideCourse?.replay(s);
    },
    onClose() {
      const prior = review;
      trail.hide();
      aircraftPose.pose(prior.pose);
      review = null;
      stage('result');
      setView(prior.view);
      if (prior.reaction && waterRun && motion.matches && session.aircraftId !== 'ren') {
        reaction = {...prior.reaction,start:Math.min(prior.reaction.start,flightClock.now()-2500)};
        startLandingCamera(true);
      }
      $('result-replay').focus({ preventScroll: true });
    },
  });
  // One scene per flight, read once. The previous trace belongs to this
  // score, so a later attempt never changes it. Matches compare nothing.
  const moments = new WeakMap();
  function momentFor(run, score) {
    if (glideCourse) return glideCourse.moment();
    if (!run) return null;
    if (!moments.has(run)) {
      const cruise = run.aircraftId === session.aircraftId ? session.cruiseSpeed : undefined;
      moments.set(run, decisiveMoment(run, { last: games.match ? null : score?.review?.last, cruise }));
    }
    return moments.get(run);
  }
  $('result-replay').onclick = () => {
    if (!resultRecord?.run || review) return;
    captions.clear();
    review = { pose: aircraftPose.sample, view: view(), reaction };
    stage('replay');
    const score = records.forRun(resultRecord.summary);
    const mode = score?.mode ?? inputMode();
    replay.open(resultRecord, score?.review, {
      moment: momentFor(resultRecord.run, score), inspection:glideCourse?.inspection(), mode, note: glideCourse ? '' : replayNote(score, mode),
    });
    setView('aircraft');
  };

  function showResult({ summary, run }) {
    const score = games.match ? { metres:summary.distance.toFixed(2), best: toCm(summary.distance), personal:'first' } : records.forRun(summary);
    if (glideCourse) score.gates = resultRecord.gates;
    announceResult({ kind: 'scored', run: summary, score, replayAvailable: Boolean(run) });
  }
  function announceResult(outcome) {
    workshop?.result(outcome.score?.trial);
    showRecordBoard(outcome);
    if (screen === 'landing' || screen === 'ruling') {
      const beat = landingBeat(outcome.score,false,false);
      reaction ??= {start:flightClock.now(), success:beat.success, close:beat.close, highlight:beat.highlight, perfect:beat.perfect, official:outcome.score?.official};
      if (waterRun && motion.matches && session.aircraftId !== 'ren') startLandingCamera(true);
    }
    competition.result(outcome.kind, outcome.frame);
    if (outcome.score?.gates) glideCourse.result(resultRecord.run);
    games.result(outcome);
    if (reaction && $('record-board').dataset.reaction==='lead') reaction.success = true;
    if (reaction) {
      reaction.variant = turnNumber % 3;
      if (games.match?.done) {
        reaction.success = games.match.lastWon;
        if (!reaction.success) reaction.highlight = reaction.perfect = false;
      }
    }
    stage('result');
    const title = games.match?.done ? $('standings').firstElementChild : $('result-heading');
    title.focus({ preventScroll: true });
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
  function returnToSetup() {
    if (!ringMode) distanceSky = drawSky(distanceSky);
    changeConditions();
    prepare();
    forecast();
  }
  $('return-to-setup').onclick = $('flight-action').onclick = () => games.exit();
  $('retry').onclick = () => games.match ? games.retry() : aim(competition.courseSelected || session.aircraftId !== 'ren');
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
    const moving = !retry && workshop && screen === 'setup' && motion.matches && session.aircraftId !== 'ren';
    quickRetry = retry === true;
    if (moving) {
      transfer = {seconds:0,last:flightClock.now()};
      $('canvas-host').style.setProperty('--boarding',0);
      document.body.setAttribute('data-transport','');
    }
    tilt.prepare();
    turnNumber++;
    // Lock the date from aiming through the result, including every turn of a match.
    const continuingMatch = games.match && games.match.current.id > 0;
    if (daily && !continuingMatch && daily.date !== dailyCourse(session.weather).date) forecast();
    competition.begin(session, daily?.offset);
    resetAttempt();
    updateHeading();
    stage(moving ? 'transfer' : 'align');
    setView('pilot');
    $('viewer').focus({ preventScroll: true });
  }
  const skipTransport = workshop && document.createElement('button');
  if (skipTransport) {
    skipTransport.id = 'skip-transport';
    skipTransport.textContent = 'スキップ';
    skipTransport.onclick = finishTransfer;
    $('viewer').append(skipTransport);
  }
  function finishTransfer() {
    if (screen !== 'transfer') return;
    stage('align');
    setView('pilot');
    updateHeading();
    $('viewer').focus({ preventScroll:true });
  }
  function confirmHeading() {
    if (screen !== 'align') return;
    advanceHeading(flightClock.now());
    beginCountdown();
  }
  function beginCountdown() {
    if (!quickRetry) document.dispatchEvent(new Event('flight-confirm'));
    tilt.calibrate();
    countdown = { seconds: quickRetry ? (session.aircraftId === 'ren' ? spinCue : retryStart) : 0, last: flightClock.now() };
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
    if (!count && !cue.go && session.aircraftId !== 'ren')
      document.dispatchEvent(new CustomEvent('wing-call',{detail:cue.wing || cue.label}));
    call.classList.toggle('counting', count);
    call.classList.toggle('checking', !count && !cue.go);
    call.dataset.wing = cue.wing;
    call.dataset.cue = count ? cue.label : '';
    $('call-speaker').hidden = !cue.wing;
    const side = cue.wing === 'left' ? '左' : cue.wing === 'right' ? '右' : '';
    $('call-speaker').textContent = side && side + (session.aircraftId === 'qx25' ? '側' : '翼');
    $('call-text').textContent = cue.label;
  }
  function start(now, seconds) {
    const attempt = session.startAttempt({ keepHistory: !competition.rings && !games.match, ringCourse: competition.rings, courseId: competition.course.id });
    active = { attempt, seconds, last: now, skills:glideSkills(session.cruiseSpeed), quietUntil:0 };
    clearInput();
    trail = makeTrail(null, trialColor(attempt.number));
    active.releaseWaveTime = sceneSeconds() + session.launch.duration - seconds;
    if (!competition.rings && !glideCourse) {
      const best = games.match ? games.match.leader : records.bestMetres(session);
      distanceMarks = makeDistanceMarks(session.launch, best, Boolean(games.match));
      active.commentary = createRaceCommentary(best, detail =>
        document.dispatchEvent(new CustomEvent('flight-milestone', {detail})), Boolean(games.match));
    } else active.commentary = createRaceCommentary();
    active.nextShoreCheck = active.nextRadio = active.lastRing = 0;
    stage('flight');
    pedals.setActive(session.aircraftId === 'ren');
    $('viewer').focus({ preventScroll: true });
    advanceFlight(now);
  }
  function finish(run) {
    if (games.match) {
      const { aircraftId, weather, distance, duration } = run;
      resultRecord = { summary:{aircraftId,weather,distance,duration}, run };
    } else {
      resultRecord = session.latest;
      const score=records.record(resultRecord.summary, run, session.cruiseSpeed);
      // Save the active input before landing ends the gyro session.
      if (glideCourse) {
        score.gates = glideCourse.score();
        score.official = null;
      }
      score.mode = inputMode();
      if (glideCourse) {
        if (session.aircraftId==='custom') score.trial=workshop?.record(resultRecord.summary,score.gates.points,daily.wind);
        games.record(run,null,null,score.gates);
      }
      else {
        if (session.aircraftId === 'custom') score.trial=workshop?.record(resultRecord.summary);
        games.record(run,score.trial,score.skills);
      }
    }
    if (glideCourse) resultRecord.gates = glideCourse.score();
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
    const score = games.match ? {metres:run.distance,gates:resultRecord.gates} : records.forRun(resultRecord?.summary);
    landing = { start: flightClock.now(), outcome, official:score?.official, ...landingBeat(score, motion.matches, view() === 'pilot') };
    // Multiplayer standings are only decided when the turn is submitted.
    if (outcome || games.match || session.aircraftId === 'ren') landing.lead = 0;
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
        if (advanceTimer(transfer,now) >= 4.8) finishTransfer();
        else $('canvas-host').style.setProperty('--boarding',Math.min(1,transfer.seconds/.45,(4.8-transfer.seconds)/.32));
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
    return landingClock(elapsed,landing.hold);
  }
  function advanceLanding(now) {
    const seconds = landingTime(now);
    const elapsed = (now-landing.start)/1000;
    if (!atWater && elapsed >= landing.hold) {
      atWater = true;
      startLandingCamera(false,waterRun.samples.at(-1));
    }
    aircraftPose.pose(session.waterPose(waterRun, seconds));
    const {duration,lead,success,highlight,close,official} = landing;
    if (lead && !reaction && elapsed >= duration-lead) {
      reaction = { start:landing.start+(duration-lead)*1000, success, highlight, close, lead, official, perfect:landing.perfect, variant:turnNumber%3 };
      if (elapsed < duration) document.dispatchEvent(new CustomEvent('deck-reaction',{detail:{success,highlight,close,official}}));
    }
    if (elapsed < duration) return;
    const { outcome } = landing;
    landing = null;
    if (outcome) return announceResult(outcome);
    if (!games.match) competition.record(resultRecord.gates?.points ?? resultRecord.summary.distance, session.launch.direction);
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
    if (glideCourse && active.seconds >= session.launch.duration) glideCourse.live(active.attempt.samples);
    crewTime(active.seconds);
    if (!active.cheered && active.seconds >= session.launch.duration - 1.72) {
      active.cheered = true;
      document.dispatchEvent(new Event('team-cheer'));
    }
    $('launch-call').hidden = active.seconds >= GO_CAPTION_SECONDS;
    if (competition.rings && ['touchdown', 'release', 'glide'].includes(frame.phase)) {
      const sample = frame.sample ?? frame.run.samples.at(-1);
      const { courseLeg, courseTime, courseMiss } = sample;
      competition.update(sample);
      pedals.update(sample.sprint);
      if (frame.run || courseTime != null || courseMiss) {
        if (courseTime != null) competition.record(courseTime, session.launch.direction);
        const outcome = { kind: courseTime != null ? 'rings' : 'miss', frame: {
          count: courseLeg - sample.missed, total: competition.course.gates.length, seconds: courseTime, side: courseMiss,
          missed: sample.missed, elapsed: sample.splits.at(-1)?.elapsed,
          delta: courseTime == null ? null : competition.finish(sample),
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
    const reading = aircraftPose.pose(s);
    if (frame.phase === 'release' || frame.phase === 'glide') {
      trail.extend(active.attempt.samples);
      if (!active.airborne) {
        active.airborne = true;
        introducePitch();
        document.dispatchEvent(new Event('liftoff'));
      }
      if (s.t >= active.nextShoreCheck) {
        active.shoreAhead = session.shoreAhead(s);
        active.nextShoreCheck = s.t + SHORE_CHECK_SECONDS;
      }
      // Announce the projected tail distance used by the final score, not CG distance.
      const distance = s.tailDistance ?? s.distance;
      distanceMarks?.update(s, view());
      let call = active.commentary.airborne({ t:s.t, distance }, active.shoreAhead);
      // Keep the gate visible during an approach. Never suppress a shore warning.
      if (glideCourse && !active.shoreAhead) call = null;
      if (!competition.rings && !glideCourse) {
        const pitch=pilotInput();
        // The instrument also checks wingtip clearance and time to contact.
        // Let the same sample veto a call even if the sink rate has improved.
        const warning=reading.low || reading.stall;
        if (warning) captions.clearPraise();
        if (active.lesson && !warning && !active.shoreAhead && s.t<7 && view()==='pilot') {
          if (pitch>.25 && !active.pullTime) {
            active.pullTime=s.t;
            captions.show(inputMode()==='tilt'?'傾きを戻そう':'いったん離そう',950,'','guide');
          } else if (active.pullTime && Math.abs(pitch)<.15) {
            active.lesson=false;
            if (s.t-active.pullTime<1) captions.show('ナイス！',1050,'','guide');
          }
        }
        const timing=!active.shoreAhead && Math.abs(pitch)<.18 && view()==='pilot' && flareWindow(s,session.cruiseSpeed,reading);
        if (active.guiding && (!timing || s.t>active.guiding+1.1 || active.shoreAhead || call)) {
          captions.clearPraise();
          active.guiding=null;
          active.quietUntil=0;
        }
        if (timing && !active.prompted && !call && !warning) {
          active.prompted=true;
          active.guiding=s.t;
          const prompt={keys:'↓ を短く押して機首上げ',touch:'下にサッと引いて機首上げ',tilt:'手前に少し傾けて機首上げ'};
          captions.show(prompt[inputMode()],1100,'','guide');
          document.dispatchEvent(new CustomEvent('flight-milestone',{detail:'flare'}));
        }
        if (active.guiding) call=null;
        if (call || active.shoreAhead) active.quietUntil=s.t+2.2;
        // Near the water only the landing stretch may interrupt the pilot.
        const quiet = skillQuiet(s,reading,active.guiding || s.t<active.quietUntil);
        const earned = active.skills(s,pitch,quiet,pilotInput(2));
        if (earned && captions.show(earned.text,1200,'',earned.id)) {
          document.dispatchEvent(new CustomEvent('flight-milestone',{detail:earned.cue ?? earned.id}));
        }
      }
      const radio = competition.rings && !active.shoreAhead && boatAdvice(s);
      if (radio) captions.show(radio, 2200, '伴走艇');
      else if (call && (active.shoreAhead || !competition.rings)) {
        const goal = /自己ベスト|トップ/.test(call);
        captions.show(call,active.shoreAhead ? 6500 : / m 通過$/.test(call) ? 1750 : 1400,'',
          goal ? (call.includes('あと') ? 'near' : 'best') : '');
      }
    }
  }
  changeConditions();
  function forecast() {
    daily = glideCourse ? dailyCourse(session.weather) : null;
    competition.configure(session,daily);
    $('flight-mode').hidden = session.aircraftId === 'ren';
    $('play-together').hidden = session.aircraftId === 'ren';
    workshop?.show(session.aircraftId === 'custom', selectedWeather(),daily?.wind);
    for (const label of $('wind-summary').children) label.hidden = label.dataset.sky !== (daily ? 'daily' : sky());
  }
  $('pick-course').onchange = () => {
    forecast();
    aircraftPose.placeOnDeck(session.launch, session.onDeck);
  };
  forecast();
  function changeConditions(direction = session.launch.direction) {
    session.select(selectedWeather(), direction, ringMode ? 'rings' : 'distance');
    const preview = session.onDeck;
    aircraftPose.placeOnDeck(session.launch, preview);
  }
  $('difficulty').onchange = () => { changeConditions(); forecast(); };
  function visibleWeather() {
    return resultRecord?.run?.weather ?? session.weather;
  }
  const updatePicker = bindAircraftPicker(session.aircraftId, () => screen === 'setup', async id => {
    const loading = $('loading');
    const name = aircraftCards[id].name;
    setLaunchState(name);
    loading.hidden = true;
    try {
      const entry = await selectAircraft(id);
      ({ session, aircraftPose } = entry);
      changeConditions();
      forecast();
      if (view() === 'aircraft') setView('aircraft');
      return true;
    } catch (error) {
      console.error(error);
      loading.textContent = name + 'を読み込めませんでした。もう一度機体を選んでください。';
      loading.hidden = false;
      return false;
    } finally {
      setLaunchState();
    }
  }, ringMode);
  $('flight-mode').onchange = () => {
    selectMode($('mode-rings').checked);
    updatePicker(ringMode);
    changeConditions(0);
    forecast();
    const url = new URL(location.href);
    if (ringMode) url.searchParams.set('rings','1');
    else url.searchParams.delete('rings');
    history.replaceState(history.state, '', url);
  };
  workshop?.onFly(async design => {
    const redesign = screen === 'result';
    const direction = session.launch.direction;
    ({ session, aircraftPose } = await selectAircraft('custom', design));
    updatePicker(ringMode,'custom');
    changeConditions(direction);
    forecast();
    prepare();
    aim(redesign);
  });
  setLaunchState();
  stage('setup');
  return {
    tick, aim,
    get idleView() {
      return flightClock.paused || screen === 'align' ||
        (screen === 'result' && (!reaction || flightClock.now()-reaction.start > 8000));
    },
    get crewShot() {
      if (!motion.matches || session.aircraftId === 'ren') return null;
      if (screen === 'countdown' && !quickRetry) return wingShot(countdown.seconds);
      if (!reaction || !['landing','result'].includes(screen)) return null;
      const seconds = (flightClock.now()-reaction.start)/1000;
      return seconds < 2.3 ? {...reaction,seconds} : null;
    },
    get transportTime() { return transfer?.seconds; },
    suspendInput() { releaseInput(); captions.clear(); },
    get motionRate() {
      if (flightClock.paused) return 0;
      if (review) return replay.motionRate;
      return active || countdown || landing || finishRun || ruling?.wreckAt ? 1 : 0;
    },
    get inGlideCourse() { return Boolean(glideCourse); },
    get gateShot() { return review && glideCourse?.shot(replay.time,replay.moment); },
    get approach() { return glideCourse?.approach ?? 0; },
    get showCourse() {
      return !glideCourse && session.aircraftId !== 'ren' && screen !== 'transfer' && screen !== 'setup';
    },
    get selectedCourse() { return competition.courseSelected ? competition.course.id : null; },
    get courseId() { return competition.course.id; },
    get ringLeg() {
      if (finishRun) return aircraftPose.sample.courseLeg;
      if (!competition.courseSelected || !['setup','align','countdown','flight'].includes(screen)) return null;
      return active ? aircraftPose.sample?.courseLeg ?? 0 : 0;
    },
    get gliding() {
      return review ? replay.time < resultRecord.run.duration : Boolean(active?.airborne);
    },
    get cockpitWash() {
      if (!landing?.hold || atWater || !motion.matches) return null;
      return Math.min(1,(flightClock.now()-landing.start)/(1000*landing.hold));
    },
    get waterShot() {
      if (!landing || !atWater || !motion.matches) return null;
      const elapsed = (flightClock.now()-landing.start)/1000;
      return (elapsed-landing.hold)/(landing.duration-landing.lead-landing.hold);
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
      const recovery = reaction && screen === 'result' && motion.matches && waterRun && session.aircraftId !== 'ren'
        ? Math.max(0,(now-reaction.start)/1000) : 0;
      return { samples: run.samples, time, stopTime: run.duration, recovery, celebrate:reaction };
    },
    surfaceTime(windTime) {
      if (active || review || ruling || (glideCourse && (screen === 'align' || screen === 'countdown'))) return windTime;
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
