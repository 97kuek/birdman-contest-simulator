// Isolate initial bank and steady crosswind. Use the same wheel, propeller, ground
// contact and catcher models as the interactive 富士川 trial (SI units).
import { pathToFileURL } from 'node:url';
import { createRunwayTrial } from '../src/application/runway-trial.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { createWake } from '../src/domain/ren-aerodynamics.js';
import { releaseState } from '../src/domain/aircraft-dynamics.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { advanceState, STEPS_PER_SECOND } from '../src/domain/flight.js';
import { driveState, driveSnapshot } from '../src/domain/ren-drive.js';
import { ROLLING_COEFFICIENT } from '../src/domain/ren-wheels.js';
import { createLandingRoll } from '../src/domain/runway-rollout.js';
import { geometryAt, hullAtControls } from '../src/domain/water-contact.js';
import { advanceCatcherApproach, shouldCallForLanding, runwayHalfWidth, runwayLength, runwayVerge } from '../src/domain/runway-support.js';
import { RAD_PER_RPM } from '../src/domain/units.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { runApproach } from './ren-catcher-approach.js';
import { createClearanceProbe } from './ren-wheel-clearance.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const hull = modelHull(createRenAircraft()), profile = aircraftProfile('ren');
// Keep the same pre-contact wing/rotor state across prescribed bank
// sweeps. Continuous approaches use the selected tyre model throughout.
const trim = createRunwayTrial(hull, 'calm', 0, { omitCamber: true }).advance(32, 0, 0, 300).sample;
const steps = process.argv.includes('--half-step') ? STEPS_PER_SECOND * 2 : STEPS_PER_SECOND;
const dt = 1 / steps, radians = Math.PI / 180;
const bankAngles = [-18, -15, -10, -6, -3, 0, 3, 6, 10, 15, 18];
export function landing(bankDegrees, {
  speed = 7, headingDeg = 0, trackDeg = 0, headingRateDeg = 0, steps: frequency = steps,
  earlyApproach = true, gear, grassRolling, omitCamber, omitYawDamping, windField, omitTipYaw = false,
  corneringStiffness, observeLoads, observePose, grassWingFriction, tipSlipSpeed, observeTip,
} = {}) {
  const steps = frequency, dt = 1 / steps;
  const bank = bankDegrees * radians, heading = headingDeg * radians, track = trackDeg * radians;
  const rightSpeed = speed * Math.sin(track), forwardSpeed = speed * Math.cos(track);
  const geometry = geometryAt(0, hullAtControls(hull, 0, 0, trim.wing), bank);
  const contact = { ...trim, bank, t: 0, forward: 676, right: 0, groundSpeed: speed, verticalSpeed: -.36,
    pitch: 0, rollRate: 0, heading, track, height: -geometry.bottom,
    // Initial rotation about the runway vertical, without a pitch input.
    pitchRate: Math.sin(bank) * headingRateDeg * radians, yawRate: Math.cos(bank) * headingRateDeg * radians,
    contactSide: geometry.contactSide, contactAft: geometry.contactAft };
  // Prescribe the last five seconds on a straight ground track into
  // the same point. The crew sees the incoming drift before touchdown.
  // Initial yaw rate is an independent perturbation at contact.
  if (earlyApproach) {
    for (let tick = 1; tick <= 5 * steps; tick++) {
      const seconds = 5 - tick * dt;
      const approach = { ...contact, t: -seconds,
        forward: contact.forward - forwardSpeed * seconds, right: contact.right - rightSpeed * seconds,
        height: contact.height - contact.verticalSpeed * seconds, bottomHeight: -contact.verticalSpeed * seconds };
      contact.catchers = advanceCatcherApproach(contact.catchers, approach, dt);
      observePose?.({ ...approach, catchers: contact.catchers }, 'flight');
    }
  }
  const roll = createLandingRoll(hull, contact, 'calm', 0, {
    gear, grassRolling, omitCamber, omitYawDamping, windField, omitTipYaw, corneringStiffness, observeLoads,
    grassWingFriction, tipSlipSpeed, observeTip,
  });
  let wheel = { ...driveState(contact), t: 0, speed: contact.groundSpeed, travel: 0, reserve: contact.reserve };
  const s = { ...contact };
  roll(s, 0);
  observePose?.(s, 'rollout');
  const checkpoints = [];
  const wingFirst = Math.abs(s.contactSide) > 1;
  const result = { bankDegrees, wheelS: wingFirst ? null : 0, scrapeS: wingFirst ? 0 : null,
    scrapeWing: wingFirst ? (s.contactSide < 0 ? 'left' : 'right') : null, peakHeadingDeg: 0, peakOffsetM: 0 };

  // Keep the same frame boundaries as the game, observing brief
  // contacts even when the finer step ends halfway through a frame.
  let substeps;
  for (let tick = 0; tick < 60 * steps;) {
    if (Number.isInteger(tick)) substeps = roll.substeps;
    tick += 1 / substeps;
    const interval = dt / substeps;
    const next = roll.coast(wheel, interval);
    const travel = next.travel - wheel.travel;
    s.forward += travel * Math.cos(s.track);
    s.right += travel * Math.sin(s.track);
    Object.assign(s, { t: next.t, groundSpeed: next.speed, ...driveSnapshot(next) });
    const held = roll(s, interval);
    observePose?.(s, 'rollout');
    if (s.wheelsOnGround) result.wheelS ??= s.t;
    if (s.scrapingWing && result.scrapeS == null) {
      result.scrapeS = s.t;
      result.scrapeWing = s.scrapingWing;
    }
    result.peakHeadingDeg = Math.max(result.peakHeadingDeg, Math.abs(s.heading / radians));
    result.peakOffsetM = Math.max(result.peakOffsetM, Math.abs(s.right));
    if ([1, 2, 5].includes(tick / steps)) {
      checkpoints.push({ seconds: tick / steps, offsetM: s.right,
        headingDeg: s.heading / radians, trackDeg: s.track / radians });
    }
    if (s.catchers.left.holding) result.leftGripS ??= s.t;
    if (s.catchers.right.holding) result.rightGripS ??= s.t;
    if (tick === 2 * steps) result.headingAt2s = s.heading / radians;
    if (s.caughtWing) result.wingGripS ??= s.t;
    if (s.catcherBrakeN > 0) result.rearGripS ??= s.t;
    if (s.wheelsStopped) result.wheelsStoppedS ??= s.t;
    if (!s.groundSpeed) result.stoppedS ??= s.t;
    const exited = Math.abs(s.right) > runwayHalfWidth + runwayVerge || s.forward > runwayLength + runwayVerge;
    if (exited || held) return { ...result, checkpoints, outcome: exited ? '範囲外' : '停止', endS: s.t,
      rolloutM: next.travel, lateralM: s.right };
    wheel = { ...next, speed: s.groundSpeed };
  }
  throw new Error('Catcher recovery did not finish');
}
function show(rows) {
  console.table(rows.map(row => Object.fromEntries(Object.entries(row).map(
    ([key, value]) => [key, typeof value === 'number' ? +value.toFixed(2) : value]))));
}

function fullTrial() {
  const trial = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
  const times = {};
  for (let tick = 1; tick <= 150 * steps; tick++) {
    const { phase, sample: s } = trial.advance(tick * dt, 0, 0, times.call === undefined ? 203 : 0);
    if (phase === 'flight' && shouldCallForLanding(s, runwayLength)) times.call ??= s.t;
    if (times.call === undefined) continue;
    const elapsed = s.t - times.call;
    if (s.touchdownAt != null) times.touch ??= s.touchdownAt - times.call;
    if (s.catchers) {
      // A runner abreast is observable from a car. Gripping is a separate event.
      // This straight trial uses ±2 m fore/aft and 2.5 m either side of the CG.
      const { frame, tail } = s.catchers;
      if (Math.abs(frame.forward - s.forward) <= 2 && Math.abs(frame.right - s.right) <= 2.5)
        times.frameAbreast ??= elapsed;
      if (s.caughtWing) times.wingGrip ??= elapsed;
      if (frame.holding) times.frameGrip ??= elapsed;
      if (tail.holding) times.tailGrip ??= elapsed;
    }
    if (s.groundSpeed === 0) times.stop ??= elapsed;
    if (phase === 'landed') return times;
  }
  throw new Error('The full trial did not complete');
}

function calmReport() {
  for (const earlyApproach of [false, true]) {
    console.log(earlyApproach ? 'Approach before contact' : 'Wait until contact');
    show(bankAngles.map(bank => {
      const { checkpoints, leftGripS, rightGripS, scrapeWing, ...summary } = landing(bank, { earlyApproach });
      return summary;
    }));
  }
  console.log('Neutral 203 W trial, times relative to the call (s); call in trial time');
  show([fullTrial()]);
}

// An independent free-flight pair: measure actual translation before the tyres
// constrain the ground track. Its terminal state is not fed to the bank sweep.
function airborneDrift(windField) {
  const launch = { windSurface: 'runway', rotorMode: trim.rotorMode, edgeRight: 0, edgeForward: 0, edgeHeight: 0, dropStep: 0, heading: 0, speed: 7 };
  const model = poweredFlightDynamics(profile, launch, 'calm', 0, windField);
  let s = { wake: createWake(), ...releaseState(launch, true, true, profile), height: 3, u: 7, w: -.36,
    pitch: 0, q: 0, omega: trim.rpm * RAD_PER_RPM, propellerAngle: 0,
    leftTip: trim.wing.leftTip, rightTip: trim.wing.rightTip };
  for (let tick = 0; tick < 2 * steps; tick++) {
    const t = tick * dt;
    const mid = advanceState(s, model.rates(s, t, 0, 0, undefined, 0), dt / 2, 0);
    s = advanceState(s, model.rates(mid, t + dt / 2, 0, 0, undefined, 0), dt, 0);
    const geometry = geometryAt(s.pitch, hullAtControls(hull, 0, 0, {
      leftTip: s.leftTip, rightTip: s.rightTip, leftTwist: 0, rightTwist: 0,
    }), s.bank);
    if (s.height + geometry.bottom <= 0) throw new Error('Airborne control touched the runway');
  }
  return { offsetM: s.right, headingDeg: s.heading / radians, trackDeg: (s.heading + Math.atan2(s.v, s.u)) / radians };
}

function crosswindReport() {
  const motion = [], catches = [], airborne = [];
  for (const crosswind of [-0.5, 0, 0.5]) {
    // Positive crosswind enters the relative airflow from aircraft right.
    const windField = () => ({ crosswind, headwind: 0, updraft: 0 });
    const wind = crosswind < 0 ? '左から' : crosswind > 0 ? '右から' : '無風';
    airborne.push({ wind, ...airborneDrift(windField) });
    for (const bank of bankAngles) {
      const full = landing(bank, { windField });
      const control = landing(bank, { windField, omitTipYaw: true });
      const a = full.checkpoints.at(-1), b = control.checkpoints.at(-1);
      motion.push({ bank, wind, offsetM: a.offsetM, headingDeg: a.headingDeg, trackDeg: a.trackDeg,
        noTipYawOffsetM: b.offsetM, noTipYawHeadingDeg: b.headingDeg,
        tipYawEffectDeg: a.headingDeg - b.headingDeg, tipOffsetEffectM: a.offsetM - b.offsetM });
      const scrapedWingGripS = full.scrapeWing === 'right' ? full.rightGripS : full.leftGripS;
      const gripMinusScrapeS = full.scrapeS != null && scrapedWingGripS != null ? scrapedWingGripS - full.scrapeS : null;
      catches.push({ bank, wind, scrapeWing: full.scrapeWing, scrapeS: full.scrapeS,
        leftGripS: full.leftGripS ?? null, rightGripS: full.rightGripS ?? null, gripMinusScrapeS,
        rearGripS: full.rearGripS ?? null, finalOffsetM: full.lateralM, outcome: full.outcome });
    }
  }
  console.log('2 s airborne from the same wings-level approach state');
  show(airborne);
  console.log('5 s after first contact; positive offset, heading and track are to runway right');
  show(motion);
  console.log('First contact to first grip of each wing and the first rear catcher (s)');
  show(catches);
}

export const steeringPulses = [[87, 89, -1], [90, 93, 1], [94, 95, -1]];

// Continuous trial. Measure position in runway axes, but compare the
// yaw change with the nose direction at the instant of first contact.
export function flyApproach(pulses, { omitCamber, omitYawDamping, instantRudder, rollout, holdAfterDetection = 0, rolloutTurn } = {}) {
  const trace = [], approach = new Array(2 * STEPS_PER_SECOND);
  // Capture transitions inside the adaptive wheel steps. A grip lasting
  // less than one display frame must not be counted as a sustained hold.
  const grips = { left: [], right: [] };
  function trackGrip(events, time, held) {
    if (held !== (events.length % 2 === 1)) events.push(time);
  }
  let entry, index = 0, heldTurn = 0, commandTime;
  const run = runApproach(hull, 'calm', 0, {
    hz: STEPS_PER_SECOND, omitCamber, omitYawDamping, instantRudder,
    rollout: { ...rollout, observeLoads(s) {
      trackGrip(grips.left, s.time, s.leftHeld);
      trackGrip(grips.right, s.time, s.rightHeld);
      rollout?.observeLoads?.(s);
    } },
    rudder: t => {
      if (entry && rolloutTurn) return rolloutTurn(t - commandTime);
      if (entry) return t <= commandTime + holdAfterDetection + 1e-9 ? heldTurn : 0;
      commandTime = t;
      heldTurn = pulses.find(([start, end]) => t > start && t <= end)?.[2] ?? 0;
      return heldTurn;
    },
    observe(s, phase) {
      if (phase !== 'flight' && phase !== 'rollout') return;
      if (phase === 'rollout') entry ??= s;
      if (entry && s.t > entry.t + 5 + 1e-8) return;
      const slip = s.groundSpeed * Math.sin(s.track - s.heading);
      const point = { t: s.t, x: s.right, forward: s.forward, height: s.height, pitchDeg: s.pitch / radians,
        heading: s.heading, trackDeg: s.track / radians,
        bankDeg: s.bank / radians, slipMps: slip, rudderDeg: s.rudderDeg,
        turnDegS: (s.pitchRate * Math.sin(s.bank) + s.yawRate * Math.cos(s.bank)) / Math.cos(s.pitch) / radians };
      if (entry) trace.push(point);
      else approach[index++ % approach.length] = point;
    },
  });
  if (run.phase !== 'landed' || !entry || entry.t !== run.touch) throw new Error('No resolved touchdown');
  const start = index % approach.length;
  const samples = approach.slice(start).concat(approach.slice(0, start), trace).filter(Boolean).map(({ t, x, heading, ...s }) => ({
    t: t - entry.t, offsetM: x - entry.right, headingDeg: (heading - entry.heading) / radians, ...s,
  }));
  const recovery = samples.find(s => s.t > 0 && s.headingDeg < 0);
  const returnS = recovery && samples.find(s => s.t > recovery.t && s.headingDeg >= 0)?.t;
  return { pulses, touch: run.touch, detectionLagS: commandTime - run.touch, headingDeg: entry.heading / radians, right: entry.right,
    leftS: grips.left[0], rightS: grips.right[0], grips, returnS, samples };
}

// Match the two initial angles independently. Repeating the same angle
// for both rotates the path without changing the wheel slip.
function driftReport() {
  const cases = [];
  for (const headingDeg of [0, -2, -4]) for (const trackDeg of [0, -2, -4]) {
    for (const headingRateDeg of [0, -5]) {
      let impulseNs = 0, elapsed = 0;
      const samples = [];
      const result = landing(2, { headingDeg, trackDeg, headingRateDeg,
        observePose(s, phase) {
          if (phase !== 'rollout') return;
          if (s.t >= samples.length / 4 - 1e-8 && samples.length <= 20)
            samples.push({ t: s.t, offsetM: s.right, headingDeg: s.heading / radians - headingDeg });
        },
        observeLoads({ dt, tyreSideN }) {
          impulseNs += tyreSideN * Math.min(dt, Math.max(0, .05 - elapsed));
          elapsed += dt;
        },
      });
      cases.push({ headingDeg, trackDeg, headingRateDeg, impulseNs, samples, scrapeS: result.scrapeS });
    }
  }
  console.log(JSON.stringify(cases));
}

// Machine-readable matched pairs for the Fujikawa side-force experiment.
// A sensitivity sweep, not a fit. The cockpit video only establishes
// image-plane direction. No camera calibration or measured bank is available.
function headingReport() {
  console.log('bank_deg,initial_turn_deg_s,scrape_s,at1_deg,at2_deg,at3_deg,at5_deg,first_right_s');
  for (const bank of [0, 2, 4, 6, 8, 10, 12, 15]) {
    for (const headingRateDeg of [0, -2, -5, -10]) {
      let at3, firstRight, turnedLeft = false;
      const run = landing(bank, { headingRateDeg, observePose(s, phase) {
        if (phase !== 'rollout' || s.t > 5 + 1e-8) return;
        if (s.t >= 3 - 1e-8) at3 ??= s.heading / radians;
        if (s.heading < -1e-6) turnedLeft = true;
        if (turnedLeft && s.heading > 0) firstRight ??= s.t;
      } });
      const [one, two, five] = run.checkpoints;
      const values = [run.scrapeS, one.headingDeg, two.headingDeg, at3, five.headingDeg, firstRight];
      console.log([bank, headingRateDeg, ...values.map(x => x?.toFixed(4))].join(','));
    }
  }
}

function tyreReport(omitYawDamping, omitCamber) {
  const grassRolling = process.argv.includes('--all-paved') ? ROLLING_COEFFICIENT : undefined;
  const rows = [];
  for (const crosswind of [-.5, 0, .5]) {
    const windField = () => ({ headwind: 0, crosswind, updraft: 0 });
    for (const bank of [-15, 0, 15]) {
      for (const corneringStiffness of [2, 4, 8]) {
        const options = { windField, corneringStiffness, grassRolling, omitCamber, omitYawDamping };
        const full = landing(bank, options);
        const control = landing(bank, { ...options, omitTipYaw: true });
        rows.push({ crosswind, bank, corneringStiffness, ...full, withoutTipYaw: control.checkpoints });
      }
    }
  }
  console.log(JSON.stringify(rows, null, 2));
}

// Keep the initial wing shape, descent rate and attitude fixed. Only change
// speed or bank. Compare the solver against a fresh projection of the mesh.
function contactReport() {
  const clearance = createClearanceProbe();
  const rows = [];
  for (const bank of [-18, 0, 18]) for (const speed of [5, 7, 8]) {
    const row = { bank, speed, frontS: null, rearS: null, maxPenetrationM: 0,
      wingImpulseBeforeGearNs: 0, peakPitchDeg: 0, maxWheelGapM: 0 };
    const result = landing(bank, {
      speed,
      observeLoads({ frontNormalN, rearNormalN, tipNormalN, dt }) {
        if (row.frontS == null && row.rearS == null && !frontNormalN && !rearNormalN)
          row.wingImpulseBeforeGearNs += tipNormalN * dt;
      },
      observePose(s, phase) {
        if (phase !== 'rollout') return;
        if (s.frontLoadN > 0) row.frontS ??= s.t;
        if (s.rearLoadN > 0) row.rearS ??= s.t;
        row.maxPenetrationM = Math.max(row.maxPenetrationM, -clearance(s));
        row.maxCompressionM = Math.max(row.maxCompressionM ?? 0, s.frontCompression, s.rearCompression);
        row.peakLoadN = Math.max(row.peakLoadN ?? 0, s.frontLoadN, s.rearLoadN);
        row.peakPitchDeg = Math.max(row.peakPitchDeg, Math.abs(s.pitch / radians));
        row.maxWheelGapM = Math.max(row.maxWheelGapM, s.wheelGap);
        if (s.t >= .25 - 1e-9 && !row.quarter) row.quarter = { height: s.height, verticalSpeed: s.verticalSpeed,
          wheelGap: s.wheelGap, tip: bank > 0 ? s.wing.rightTip : s.wing.leftTip };
      },
    });
    rows.push({ ...row, wheelS: result.wheelS, outcome: result.outcome });
  }
  console.log(JSON.stringify(rows, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const omitCamber = process.argv.includes('--no-camber');
  const omitYawDamping = process.argv.includes('--free-yaw');
  if (process.argv.includes('--approach') || process.argv.includes('--steering')) {
    const [left, right, counter] = steeringPulses;
    if (process.argv.includes('--steering')) {
      // Same airborne history. Vary only the release time of the last command.
      const report = [0, .05, .1, .15, .2, .25].map(holdAfterDetection => ({
        holdAfterDetection, ...flyApproach([left, right, counter], { omitCamber, omitYawDamping, holdAfterDetection }),
      }));
      console.log(JSON.stringify(report));
    } else {
      const trials = [[], [left], [left, right], [left, right, counter]];
      // Sweep the changeover with no neutral gap. Release on the first
      // observation of contact so only the airborne history changes.
      for (let t = 93.25; t <= 94.75; t += .25) trials.push([left, [90, t, 1], [t, t + 1, -1]]);
      console.log(JSON.stringify(trials.map(pulses => flyApproach(pulses, { omitCamber, omitYawDamping }))));
    }
  } else if (process.argv.includes('--drift')) driftReport();
  else if (process.argv.includes('--contacts')) contactReport();
  else if (process.argv.includes('--scrape')) {
    const { scrapeReport } = await import('./ren-runway-scrape.js');
    scrapeReport(landing, dt);
  } else if (process.argv.includes('--heading')) headingReport();
  else if (process.argv.includes('--tyres')) tyreReport(omitYawDamping, omitCamber);
  else if (process.argv.includes('--crosswind')) crosswindReport();
  else calmReport();
}
