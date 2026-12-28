import { isPowered } from '../domain/aircraft-kind.js';
import { toCm, trialResult } from '../application/marks.js';
import { MAX_LAUNCH_HEADING_DEGREES, WATER_RUNOUT_SECONDS } from '../domain/flight.js';
import { cruiseBand } from '../domain/glide-state.js';
import { dailyCourse } from '../domain/glide-rings.js';
import { skyAt } from '../application/forecast.js';
import { setupCompetition } from './competition.js';
import { stamina } from '../domain/ren-practice.js';
import { createRaceCommentary } from '../application/race-commentary.js';
import { setupLakeGames } from './lake-games.js';
import { glideSkills, flareWindow, skillQuiet } from '../application/glide-skills.js';
import { landingBeat, landingClock } from '../application/lake-games.js';
import { launchCue, retryStart, poweredRetryStart, wingShot } from '../application/launch-sequence.js';
import { FlightRecords } from '../application/flight-records.js';
import { decisiveMoment } from '../application/glide-moment.js';
import { trialReview, trialChart } from '../application/trial-review.js';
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

const startOptions = new URLSearchParams(globalThis.location?.search);
export const previewGhost = import.meta.env?.DEV && startOptions.get('ghost') === '1';
let ringMode = !previewGhost && startOptions.get('rings') === '1';
let distanceSky = skyAt();
const sky = () => ringMode || previewGhost ? 'day' : distanceSky;
export function selectedWeather() {
  return sky() + '-' + $('difficulty').value;
}

export function setupTrials({
  session,
  aircraftPose,
  selectAircraft, setLaunchState, workshop,
  crewTime,
  crewAnswer,
  makeTrail, makeDistanceMarks,
  setView,
  view,
  startLandingCamera,
  sceneSeconds, flightClock,
  playSplash, createGlideCourse,
}) {
  const captions = setupCaptions();
  const competition = setupCompetition(captions,()=>{
    if (screen==='setup') $('launch').click();
    else aim(true);
  });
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
  }, returnToSetup, () => ({ aircraftId:session.aircraftId, weather:session.weather, activity:isPowered(session.aircraftId) ? 'trial' : session.activity }));
  let reaction, distanceMarks, daily, turnNumber = 0;
  let screen = 'setup';
  let countdown, active, landing, ruling, review, quickRetry;
  // The session owns the history. Only the displayed attempt owns a GPU trail.
  let transfer;
  let trail, resultRecord, waterRun, atWater = false;
  const shownControls = new Set();
  function inputMode() {
    return globalThis.matchMedia?.('(any-pointer: coarse)').matches ? 'touch' : 'keys';
  }
  function introducePitch() {
    if (view() !== 'pilot') return;
    const mode = inputMode();
    const lessonKey = session.aircraftId+mode;
    if (!games.match && shownControls.has(lessonKey)) return;
    if (!games.match) shownControls.add(lessonKey);
    active.lesson = !competition.timed && !glideCourse && !games.match && session.weather.endsWith('-easy');
    const hint = {keys:'↓ で機首を上げる　↑ で下げる',touch:'指を下に引くと機首が上がる'};
    captions.show(competition.timed ? (mode==='keys'?'← → で旋回　3 で加速':'左右にドラッグして旋回') : hint[mode],1700,'','guide');
  }
  const advanceToInputTime = () => tick(flightClock.now());
  const canControl = () => !flightClock.paused;
  const pedals = bindPedalControls(advanceToInputTime, canControl);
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
    if (name !== 'transfer') {
      transfer = null;
      document.body.removeAttribute('data-transport');
    }
    screen = name;
    competition.stage(name);
    games.stage(name, competition.rival);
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
    help.hidden = !['align','countdown','flight'].includes(name);
    if (!help.hidden) $('cruise-band').textContent = cruiseBand(session.cruiseSpeed) + ' m/s';
    menu.title = help.hidden ? 'メニュー' : 'メニュー・操作ガイド (H)';
    menu.setAttribute('aria-keyshortcuts',help.hidden ? '' : 'H');
    $('launch-call').hidden = name !== 'countdown';
    if (skipTransport) skipTransport.hidden = name !== 'transfer';
    $('flight-action').hidden = !['transfer','align', 'countdown', 'flight'].includes(name);
    $('flight-action').textContent = games.match ? '対戦を終了' : name === 'flight' ? '飛行をやめる' : '機体を変更';
  }
  const { pilotInput, clearInput, releaseInput, advanceHeading, stopHeading } = bindPilotControls({
    readTime: flightClock.now,
    isFlying: () => canControl() && Boolean(active),
    canSkip: () => screen === 'transfer' && canControl(),
    skip: () => skipTransport.click(),
    isAiming: () => canControl() && screen === 'align',
    view,
    readHeading: () => session.launch.direction,
    setHeading,
    confirmHeading,
    advanceToInputTime,
    advanceToDragTime: () => advanceAttempt(flightClock.now()),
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
  function showFlightPose(s) {
    const ghost = competition.timed && competition.ghostAt(s);
    return aircraftPose.pose(ghost ? { ...s, ghost } : s);
  }
  const replay = setupReplay({
    canControl,
    readTime: flightClock.now,
    playSplash,
    showPose(s, afterContact) {
      const { run } = resultRecord;
      if (afterContact > 0) {
        s = session.waterPose(run, afterContact);
        aircraftPose.pose(s);
      } else showFlightPose(s);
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
      if (prior.reaction && waterRun && motion.matches) {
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
    // A time trial never draws a live line. Upload its track only on replay.
    trail ??= makeTrail(resultRecord.run, trialColor(resultRecord.number));
    review = { pose: aircraftPose.sample, view: view(), reaction };
    stage('replay');
    const score = records.forRun(resultRecord.summary);
    const mode = score?.mode ?? inputMode();
    const trial=competition.timed ? resultRecord.report : null;
    replay.open(resultRecord, trial ? trialChart(resultRecord.run,trial) : score?.review, trial ? {
      moment:trial.moment,inspection:trial.sections,
    } : {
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
    captions.clear();
    workshop?.result(outcome.score?.trial);
    showRecordBoard(outcome);
    if (screen === 'landing' || screen === 'ruling') {
      const beat = landingBeat(outcome.score,false,false);
      reaction ??= {start:flightClock.now(), success:beat.success, close:beat.close, highlight:beat.highlight, perfect:beat.perfect, official:outcome.score?.official};
      if (waterRun && motion.matches) startLandingCamera(true);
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
    trail = resultRecord = waterRun = active = countdown = ruling = landing = null;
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
    if (!ringMode) distanceSky = skyAt();
    changeConditions();
    prepare();
    forecast();
  }
  $('return-to-setup').onclick = $('flight-action').onclick = () => games.exit();
  $('retry').onclick = () => games.match ? games.retry() : aim(true);
  function aim(retry = false) {
    const moving = !retry && workshop && screen === 'setup' && motion.matches;
    quickRetry = retry === true;
    if (moving) {
      transfer = {seconds:0,last:flightClock.now()};
      $('canvas-host').style.setProperty('--boarding',0);
      document.body.setAttribute('data-transport','');
    }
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
  const skipTransport = $('skip-transport');
  if (skipTransport) skipTransport.onclick = finishTransfer;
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
    countdown = { seconds: quickRetry ? (isPowered(session.aircraftId) ? poweredRetryStart : retryStart) : 0, last: flightClock.now() };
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
    if (!count && !cue.go)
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
    const attempt = session.startAttempt({ keepHistory: !games.match && !competition.timed, ringCourse: competition.timed, courseId: competition.course.id });
    active = { attempt, seconds, last: now, skills:glideSkills(session.cruiseSpeed), quietUntil:0 };
    clearInput();
    if (!competition.timed) trail = makeTrail(null, trialColor(attempt.number));
    active.releaseWaveTime = sceneSeconds() + session.launch.duration - seconds;
    if (!competition.timed && !glideCourse) {
      const best = games.match ? games.match.leader : records.bestMetres(session);
      distanceMarks = makeDistanceMarks(session.launch, best, Boolean(games.match));
      active.commentary = createRaceCommentary(best, detail =>
        document.dispatchEvent(new CustomEvent('flight-milestone', {detail})), Boolean(games.match));
    } else active.commentary = createRaceCommentary();
    active.nextShoreCheck = 0;
    stage('flight');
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
  function beginLanding(run, outcome = null) {
    trail?.hide();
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
    if (outcome?.kind==='trial') {
      const {time,improved}=trialResult(outcome.frame);
      captions.show('ゴール！',2200,'','finish',(improved?'自己ベスト　':'')+(time/100).toFixed(2)+' 秒');
    }
    const score = outcome?.frame ? {timeTrial:outcome.frame} :
      games.match ? {metres:run.distance,gates:resultRecord.gates} : records.forRun(resultRecord?.summary);
    landing = { start: flightClock.now(), outcome, official:score?.official, ...landingBeat(score, motion.matches, view() === 'pilot') };
    // Multiplayer standings are only decided when the turn is submitted.
    if (games.match) landing.lead = 0;
  }
  function stopAttempt(sample, now, reason) {
    trail?.extend([...active.attempt.samples, sample]);
    ruling = {
      wreckAt: reason === 'structural-failure' && isPowered(session.aircraftId) ? active.attempt.wreckAt : null,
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
    captions.show(reason === 'structural-failure' ? side + 'が折れた！' : reason === 'platform-contact' ? '機体がプラットホームに接触！' : '飛行禁止区域に進入', RULING_REVEAL_MS);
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
  let nextSkyCheck = 0;
  function tick(now) {
    if (flightClock.paused) return;
    switch (screen) {
      case 'setup': {
        if (previewGhost || ringMode || games.match || now < nextSkyCheck || document.querySelector('dialog[open]')) return;
        nextSkyCheck = now + 1000;
        const current = skyAt();
        if (current !== distanceSky) {
          distanceSky = current;
          changeConditions();
          forecast();
        }
        return;
      }
      case 'transfer':
        if (advanceTimer(transfer,now) >= 4.8) finishTransfer();
        else $('canvas-host').style.setProperty('--boarding',Math.min(1,transfer.seconds/.45,(4.8-transfer.seconds)/.32));
        return;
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
    if (isPowered(session.aircraftId)) {
      const held = session.onDeckAt(cue.spinSeconds,competition.timed);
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
      // The boat has already started the race cheer on confirmed touchdown.
      if (elapsed < duration && landing.outcome?.kind !== 'trial')
        document.dispatchEvent(new CustomEvent('deck-reaction',{detail:{success,highlight,close,official}}));
    }
    if (elapsed < duration) return;
    const { outcome } = landing;
    landing = null;
    if (outcome) return announceResult(outcome);
    if (!games.match) competition.record(resultRecord.gates?.points ?? resultRecord.summary.distance, session.launch.direction);
    showResult(resultRecord);
  }
  // Apply the previous drag up to the event time, without rendering.
  function advanceAttempt(now) {
    const elapsed = advanceTimer(active, now);
    return active.attempt.advance(elapsed, pilotInput(), pilotInput(2), pedals.wattsFor(session.aircraftId));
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
    if (competition.timed && ['touchdown', 'release', 'glide'].includes(frame.phase)) {
      const sample = frame.sample ?? frame.run.samples.at(-1);
      const { courseLeg, courseTime, courseMiss } = sample;
      const charge = stamina(sample.reserve);
      if (!active.airborne) pedals.setActive(true,charge,session.aircraftId);
      if (courseLeg===3) pedals.setActive(false);
      const effort=courseLeg<3 && pedals.update(charge,sample.recovering);
      competition.update(sample,effort,pilotInput(2));
      if (frame.run || courseTime != null || courseMiss) {
        const run=frame.run ?? active.attempt.trialRun();
        if (courseTime != null) competition.record(courseTime, session.launch.direction);
        const previousTrial=competition.previousTrial;
        const outcome = { aircraftId:session.aircraftId, kind: courseTime != null ? 'trial' : 'miss', replayAvailable:true, frame: {
          count: courseLeg - sample.missed, total: competition.course.gates.length, seconds: courseTime, side: courseMiss,
          rounding: sample.splits[1]?.score-sample.turnAt,
          rival:competition.rival,
          delta: courseTime == null ? null : competition.finish(sample,run.samples),
          course: competition.course,
        } };
        if (courseTime != null) {
          outcome.frame.sprintFinish=stamina(run.samples.find(s=>s.courseLeg===3)?.reserve)<=.1 &&
            run.samples.some(s=>s.courseLeg===2 && s.effort>300);
          games.record(run,outcome.frame);
        }
        const report=trialReview(run,previousTrial);
        resultRecord={run,number:active.attempt.number,report};
        outcome.frame.section=report.highlight;
        if (courseTime == null) outcome.frame.leg = report.moment.title;
        outcome.frame.advice=report.advice;
        releaseWaveTimes.set(run,active.releaseWaveTime);
        if (frame.run) return beginLanding(frame.run, outcome);
        aircraftPose.pose(sample);
        active = null;
        clearInput();
        announceResult(outcome);
        return;
      }
    }
    if (frame.phase === 'touchdown') return finish(frame.run);
    if (['disqualified', 'structural-failure', 'platform-contact'].includes(frame.phase)) {
      return stopAttempt(frame.sample, now, frame.phase);
    }
    const s = frame.sample;
    const reading = showFlightPose(s);
    if (frame.phase === 'release' || frame.phase === 'glide') {
      if (!competition.timed) trail.extend(active.attempt.samples);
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
      if (!competition.timed && !glideCourse) {
        const pitch=pilotInput();
        // The instrument also checks wingtip clearance and time to contact.
        // Let the same sample veto a call even if the sink rate has improved.
        const warning=reading.low || reading.stall;
        if (warning) captions.clearPraise();
        if (active.lesson && !warning && !active.shoreAhead && s.t<7 && view()==='pilot') {
          if (pitch>.25 && !active.pullTime) {
            active.pullTime=s.t;
            captions.show('いったん離そう',950,'','guide');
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
          const prompt={keys:'↓ を短く押して機首上げ',touch:'下にサッと引いて機首上げ'};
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
      if (call && (active.shoreAhead || !competition.timed)) {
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
    const trial = isPowered(session.aircraftId);
    document.body.classList.toggle('trial',trial);
    $('flight-mode').hidden = trial;
    $('turn-help').hidden = $('trial-name').hidden = !trial;
    $('trial-name').textContent=competition.course.name+'　タイムトライアル';
    $('play-together').hidden = isPowered(session.aircraftId);
    workshop?.show(session.aircraftId === 'custom', selectedWeather(),daily?.wind);
    for (const label of $('wind-summary').children) label.hidden = label.dataset.sky !== (daily ? 'daily' : sky());
  }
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
  const direct = ringMode || previewGhost || workshop?.hasSharedDesign ||
    (import.meta.env?.DEV && startOptions.has('design'));
  let gliderRings = ringMode;
  function setCourse(rings) {
    selectMode(rings);
    const url = new URL(location.href);
    if (rings) url.searchParams.set('rings','1');
    else url.searchParams.delete('rings');
    history.replaceState(history.state, '', url);
  }
  const updatePicker = bindAircraftPicker(session.aircraftId, () => screen === 'setup', async id => {
    const loading = $('loading');
    const name = aircraftCards[id].name;
    setLaunchState(name);
    try {
      const entry = await selectAircraft(id);
      ({ session, aircraftPose } = entry);
      const rings = !isPowered(id) && gliderRings;
      if (rings !== ringMode) setCourse(rings);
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
  }, direct);
  $('flight-mode').onchange = () => {
    gliderRings = $('mode-rings').checked;
    setCourse(gliderRings);
    changeConditions(0);
    forecast();
  };
  workshop?.onFly(async design => {
    const redesign = screen === 'result';
    const direction = session.launch.direction;
    ({ session, aircraftPose } = await selectAircraft('custom', design));
    updatePicker('custom');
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
      if (!motion.matches) return null;
      if (screen === 'countdown' && !quickRetry) return wingShot(countdown.seconds,session.aircraftId);
      if (!reaction || !['landing','result'].includes(screen)) return null;
      const seconds = (flightClock.now()-reaction.start)/1000;
      return seconds < 2.3 ? {...reaction,seconds} : null;
    },
    get transportTime() { return transfer?.seconds; },
    suspendInput() { releaseInput(); captions.clear(); },
    get motionRate() {
      if (flightClock.paused) return 0;
      if (review) return replay.motionRate;
      return active || countdown || landing || ruling?.wreckAt ? 1 : 0;
    },
    get inGlideCourse() { return Boolean(glideCourse); },
    get gateShot() { return review && glideCourse?.shot(replay.time,replay.moment); },
    get approach() { return glideCourse?.approach ?? 0; },
    get showCourse() {
      return !glideCourse && !isPowered(session.aircraftId) && screen !== 'transfer' && screen !== 'setup';
    },
    get selectedCourse() { return competition.courseSelected ? competition.course.id : null; },
    get courseId() { return competition.course.id; },
    get ringLeg() {
      if (review && competition.timed) return aircraftPose.sample.courseLeg;
      if (!competition.courseSelected || !['setup','align','countdown','flight'].includes(screen)) return null;
      return active ? aircraftPose.sample?.courseLeg ?? 0 : 0;
    },
    get hasGhost() { return competition.hasGhost; },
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
      if (review) return replay.playing ? (this.cameraAtWater ? 'landing' : 'glide') : 'paused';
      if (active) return active.airborne ? 'glide' : 'run';
      return screen;
    },
    get weather() {
      return visibleWeather();
    },
    get cameraAtWater() {
      return review ? !resultRecord.run.airborneEnd && replay.time >= resultRecord.run.duration : atWater;
    },
    boatRoute(now) {
      if (ruling) return { samples: ruling.samples, time: ruling.stopTime + (now - ruling.start) / 1000, stopTime: ruling.stopTime };
      if (active) return { samples: active.attempt.samples, time: active.seconds - session.launch.duration };
      const run = waterRun ?? resultRecord?.run;
      if (!run) return {};
      const time = review ? replay.time : run.duration + (landing ? landingTime(now) : WATER_RUNOUT_SECONDS);
      const recovery = reaction && screen === 'result' && motion.matches && waterRun
        ? Math.max(0,(now-reaction.start)/1000) : 0;
      return { samples: run.samples, time, stopTime: run.duration, recovery, celebrate:reaction };
    },
    surfaceTime(windTime) {
      // Inspect the exact field that the aircraft will launch into. Waiting
      // on deck must not move the gusts past the stationary wind instruments.
      if (active || review || ruling || screen === 'align' || screen === 'countdown') return windTime;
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
      return landing ? waterRun : review ? waterRun : undefined;
    },
    contactAge(now) {
      if (landing) return landingTime(now);
      if (review && waterRun) return replay.time - resultRecord.run.duration;
      return -1;
    },
  };
}
