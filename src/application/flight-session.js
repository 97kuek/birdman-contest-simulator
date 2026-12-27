import { isPowered } from '../domain/aircraft-kind.js';
import {
  CG_HEIGHT,
  LAUNCH,
  MAX_LAUNCH_HEADING_DEGREES,
  RAMP_LENGTH,
  createFlight,
  launchProfile,
  rampAt,
  simulateFlight,
  WATER_RUNOUT_SECONDS,
  waterRunoutPose,
} from '../domain/flight.js';
import { trialById } from '../domain/time-trial.js';
import { trainerLaunch } from '../domain/trainer-launch.js';
import { aircraftShoreContact } from '../domain/shoreline.js';
import { aircraftProfile } from '../domain/aircraft-profiles.js';
import { bodyShiftFromCg, cgShiftFromBody } from '../domain/pilot-shift.js';
import { RADIANS_PER_DEGREE } from '../domain/units.js';
import { parkedWing, poweredLaunch, wingState } from '../domain/powered-launch.js';
import { coupledRotor } from '../domain/ren-rotor-motion.js';
import { wheelFrame, wheelPose } from '../domain/ren-wheels.js';
import { driveSnapshot } from '../domain/ren-drive.js';
import { reserveCapacityJ } from '../domain/ren-practice.js';
import { prelaunchPedalSeconds } from './launch-sequence.js';
import { WEATHER, windAt, windInHeading } from '../domain/weather.js';

// The absence of a mode in old records identifies the axial calculation.
export function flightRotorMode(requested) {
  if (requested === 'axial') return undefined;
  return coupledRotor(requested) ? requested : 'oblique';
}

const replayLimit = 3;
const parkedDrive = { rpm: 0, cadence: 0, activation: 0, watts: 0, reserve: reserveCapacityJ, propellerAngle: 0, crankAngle: 0 };

export function rampSample(launch, weather, elapsed, gustOffset, profile, windTime = elapsed - launch.duration + (launch.windTimeOffset ?? 0)) {
  const ramp = rampAt(launch, elapsed);
  const remaining = (launch.length ?? RAMP_LENGTH) - ramp.travel;
  const right = launch.edgeRight + (profile.releaseWheelAft ?? 0) * Math.sin(launch.heading) - remaining * launch.rightStep;
  const forward = launch.edgeForward + (profile.releaseWheelAft ?? 0) * Math.cos(launch.heading) - remaining * launch.forwardStep;
  const bottomHeight = launch.releaseMotion ? ramp.height-CG_HEIGHT : launch.edgeHeight + launch.deckClearance + remaining * launch.dropStep;
  const height = ramp.height ?? bottomHeight + CG_HEIGHT;
  const { windSurface } = launch;
  const wing = { leftTwist: 0, rightTwist: 0, leftTip: 0, rightTip: 0 };
  if (launch.releaseMotion) {
    for (const k of ['leftTip','rightTip','leftTwist','rightTwist','leftTipRate','rightTipRate']) wing[k]=ramp[k];
  }
  if (profile.propulsion) Object.assign(wing, ramp.leftTip == null ? parkedWing(profile) : wingState(ramp));
  const wind = launch.trialWind?.({right,forward,height}) ?? windAt(weather, { right, forward, height, gustOffset, windSurface, waveFlow:launch.waveFlow }, windTime);
  return {
    ...(profile.propulsion && { ...(ramp.omega == null ? parkedDrive : driveSnapshot(ramp)),
      ...(ramp.frontWheelAngle == null ? wheelPose(ramp.travel, ramp.speed) : wheelFrame(ramp)) }),
    ...(launch.rotorMode && { rotorMode: launch.rotorMode }),
    wing, bottomHeight, height,
    right, forward, windTime, gustOffset, windSurface, ...(launch.waveFlow && { waveAir:true }),
    heading: launch.heading,
    rampTravel: ramp.travel, releaseTravel: launch.releaseTravel ?? launch.length ?? RAMP_LENGTH,
    ...(profile.trainer && {boardingTime:ramp.boardingTime}),
    shift: profile.trainer ? cgShiftFromBody(0,profile,ramp.boardingTime) : profile.releaseCgShift,
    bodyShift: profile.trainer ? 0 : bodyShiftFromCg(profile.releaseCgShift, profile), elevatorDeg: 0, rudderDeg: 0,
    track: launch.heading,
    groundSpeed: ramp.speed * Math.hypot(launch.forwardStep, launch.rightStep),
    verticalSpeed: -ramp.speed * launch.dropStep,
    ...windInHeading(wind, launch.heading),
    pitch: LAUNCH.pitchDeg * RADIANS_PER_DEGREE,
    ...(launch.releaseMotion && {pitch:ramp.pitch,pitchRate:ramp.q,bank:ramp.bank,rollRate:ramp.p,
      verticalSpeed:ramp.w,groundSpeed:ramp.u}),
    speed: Math.hypot(
      ramp.speed * launch.forwardStep + wind.headwind,
      ramp.speed * launch.rightStep + (wind.crosswind ?? 0),
      (ramp.w ?? -ramp.speed * launch.dropStep) - (wind.updraft ?? 0),
    ),
  };
}

// One browser session. A trial keeps the launch conditions it started with.
export class FlightSession {
  #history = new Map();
  #replays = new Map();
  #baseline = null;
  #attemptNumber = 0;

  #gustOffset = 0;
  #drawWindOffset;
  #firstLand;
  #platformContact;
  #profile;
  #baseLaunch;
  #resolvedLaunch;
  #rotorMode;

  get cruiseSpeed() { return this.#profile.trainer?.designSpeed ?? this.#profile.cruiseSpeed; }

  get launch() {
    if (this.#profile.trainer) this.#resolvedLaunch ??= trainerLaunch(this.#profile,this.#baseLaunch,
      { weather:this.weather, gustOffset:this.#gustOffset });
    return this.#resolvedLaunch ?? this.#baseLaunch;
  }

  resolveLaunch(trial=false) {
    if (this.#profile.propulsion && this.#resolvedLaunch?.trial !== trial)
      this.#resolvedLaunch = poweredLaunch(this.#profile, this.#baseLaunch, this.weather, this.#gustOffset, undefined, trial);
    return this.launch;
  }
  #shoreContact;
  #runoutLimits = new WeakMap();
  #prepared = false;
  #runReferences = new WeakMap();

  constructor(hull, weather, drawWindOffset = () => 0, firstLand, aircraftId = 'ryukai', platformContact, { rotorMode, design } = {}) {
    this.#profile = aircraftProfile(aircraftId,design);
    this.#rotorMode = !!this.#profile.propulsion && flightRotorMode(rotorMode);
    this.aircraftId = aircraftId;
    this.#firstLand = firstLand;
    this.#platformContact = platformContact;
    this.#shoreContact = aircraftShoreContact(hull, firstLand);
    this.#drawWindOffset = drawWindOffset;
    this.hull = hull;
    this.select(weather, 0);
  }

  select(weather, direction = this.launch.direction, activity = 'distance') {
    const heading = Math.max(-MAX_LAUNCH_HEADING_DEGREES, Math.min(MAX_LAUNCH_HEADING_DEGREES, direction));
    if (weather !== this.weather) {
      this.#prepared = false;
      this.#gustOffset = 0;
    }
    this.activity = activity;
    this.weather = weather;
    this.#resolvedLaunch = null;
    const base = launchProfile(1, 0, heading, this.#profile.deckClearance, this.#profile.trainer ? this.#profile.mass : undefined);
    if (this.#rotorMode) base.rotorMode = this.#rotorMode;
    this.#baseLaunch = Object.freeze(base);
    this.#baseline = null;
  }

  get conditionKey() {
    const key = this.weather + '/' + this.launch.direction;
    return this.activity === 'rings' ? 'rings/' + key : key;
  }

  get latest() {
    const key = this.conditionKey;
    const entry = this.#history.get(key);
    return entry && { ...entry, run: this.#replays.get(key) };
  }

  get options() {
    const { push, coast, direction } = this.launch;
    return { aircraftId: this.aircraftId, weather: this.weather, gustOffset: this.#gustOffset, push, coast, direction };
  }

  get reference() {
    if (this.#profile.propulsion) return null; // A powered trim flight need not land.
    return (this.#baseline ??= simulateFlight(this.#profile.trainer ?? this.#profile.design, this.hull, this.options));
  }

  referenceFor(run) {
    if (aircraftProfile(run.aircraftId).propulsion) return null;
    if (!this.#runReferences.has(run)) {
      const { push, coast, direction } = run.launch;
      const reference = simulateFlight(run.design, this.hull, { aircraftId: run.aircraftId, weather: run.weather, gustOffset: run.gustOffset ?? 0,
        push, coast, direction });
      this.#runReferences.set(run, reference);
    }
    return this.#runReferences.get(run);
  }

  // Draw before aiming so the pilot can examine the wind before choosing a heading.
  prepareAttempt(windOffset) {
    const next = WEATHER[this.weather].field ? windOffset ?? this.#drawWindOffset() : 0;
    if (!this.#profile.trainer || this.#gustOffset!==next) this.#resolvedLaunch = null;
    this.#gustOffset = next;
    this.#prepared = true;
    this.#baseline = null;
  }

  get onDeck() {
    if (!this.#profile.propulsion) return this.onDeckAt(0);
    const base = this.#baseLaunch;
    // Held at the start of spin-up until the pilot confirms a heading.
    return rampSample(base, this.weather, 0, this.#gustOffset, this.#profile, -prelaunchPedalSeconds);
  }

  onDeckAt(spinSeconds, trial=false) {
    const time = this.#profile.propulsion ? Math.min(0, Math.max(0, spinSeconds) - prelaunchPedalSeconds) : undefined;
    return rampSample(this.resolveLaunch(trial), this.weather, time ?? 0, this.#gustOffset, this.#profile, time);
  }

  startAttempt({ keepHistory = true, ringCourse = false, courseId } = {}) {
    if (!this.#prepared) this.prepareAttempt();
    this.#prepared = false;
    const launch = this.resolveLaunch(ringCourse && !!trialById(courseId));
    const weather = this.weather;
    const key = this.conditionKey;
    const options = this.options;
    const profile = this.#profile;
    const flight = createFlight(profile.trainer ?? profile.design, this.hull, { ...options, launch, ringCourse, courseId, firstLand: this.#firstLand, platformContact: this.#platformContact });
    const platformContact = this.#platformContact;
    const rampPose = t => {
      const pose = rampSample(launch, weather, t, options.gustOffset, profile);
      if (flight.rampWingAt) pose.wing = flight.rampWingAt(t);
      return pose;
    };
    let previousRamp = rampPose(0), previousTime = 0, rampHit;
    const number = ++this.#attemptNumber;
    const remember = (run) => {
      if ((this.#history.get(key)?.number ?? 0) >= number) return;
      const { aircraftId, weather, distance, duration } = run;
      const summary = { aircraftId, weather, distance, duration, courseTime: run.samples.at(-1).courseTime };
      if (!isPowered(aircraftId)) {
        const early = run.samples.find(s => s.t >= 2);
        if (early) summary.pitchAtTwoSeconds = early.pitch / RADIANS_PER_DEGREE;
        // Stock aircraft briefly cross CLmax at release. Require 0.2 s
        // above the peak, keeping the trainer's two-sample diagnostic.
        const sustain = aircraftId === 'custom' ? 2 : 5;
        let count = 0;
        for (const [i, sample] of run.samples.entries()) {
          count = sample.stallExcess > 0 ? count + 1 : 0;
          if (count === sustain) {
            summary.stallAt = run.samples[i + 1 - sustain].t;
            break;
          }
        }
      }
      if (launch.rotorMode) summary.rotorMode = launch.rotorMode;
      this.#history.set(key, { number, summary });
      this.#replays.delete(key);
      this.#replays.set(key, run);
      if (this.#replays.size > replayLimit) this.#replays.delete(this.#replays.keys().next().value);
    };
    return {
      number,
      trialRun: () => flight.trialRun(),
      coastAfterFinish: seconds => flight.coastAfterFinish(seconds),
      wreckAt: flight.wreckAt,
      samples: flight.samples,
      // Time starts with the GO cue. The solver and recorded inputs start at release.
      advance(elapsed, pitchInput, rudder, watts) {
        const airTime = elapsed - launch.duration;
        if (previousRamp) {
          const t = Math.min(launch.duration, elapsed);
          // A flexing wing can reach the deck between frames, especially when
          // seeking directly to the release. Bound each swept contact interval.
          const interval = launch.releaseMotion && platformContact ? 1/60 : Infinity;
          do {
            const end = Math.min(t, previousTime + interval);
            const next = rampPose(end);
            const fraction = platformContact?.(previousRamp, next);
            if (fraction != null && !rampHit) {
              const travel = previousRamp.rampTravel + (next.rampTravel - previousRamp.rampTravel) * fraction;
              let low = previousTime, high = end;
              for (let i = 0; i < 18; i++) {
                const mid = (low + high) / 2;
                if (rampAt(launch, mid).travel < travel) low = mid;
                else high = mid;
              }
              rampHit = { ...rampPose(high), t: 0 };
            }
            previousTime = end;
            previousRamp = next;
          } while (previousTime < t && !rampHit);
          if (rampHit) return { phase: 'platform-contact', sample: rampHit };
          if (airTime < 0) {
            return { phase: elapsed < launch.handoffTime ? 'push' : 'handoff', sample: previousRamp };
          }
          previousRamp = null;
        }
        flight.advanceTo(airTime, pitchInput, rudder, watts);
        if (flight.failure) return { phase: 'structural-failure', sample: flight.failure };
        if (flight.disqualified) return { phase: flight.disqualified.contactReason ?? 'disqualified', sample: flight.disqualified };
        if (flight.result) {
          if (keepHistory) remember(flight.result);
          return { phase: 'touchdown', run: flight.result };
        }
        return { phase: airTime < 1 ? 'release' : 'glide', sample: flight.current() };
      },
    };
  }

  shoreAhead(sample) {
    if (!this.#shoreContact) return false;
    // Project the ground track, including sideslip. The same hull and shoreline
    // decide actual entry, but the prediction never changes the flight result.
    const lookaheadSeconds = 6;
    const travel = sample.groundSpeed * lookaheadSeconds;
    return this.#shoreContact(sample, {
      ...sample,
      right: sample.right + travel * Math.sin(sample.track),
      forward: sample.forward + travel * Math.cos(sample.track),
    }) !== null;
  }

  waterPose(run, seconds) {
    const contact = run.samples.at(-1);
    const poseAt = time => waterRunoutPose(contact, time, this.hull, run.weather);
    if ((!this.#shoreContact && !this.#platformContact) || seconds <= 0) return poseAt(seconds);
    const blocked = (a, b) => this.#shoreContact?.(a, b) != null || this.#platformContact?.(a, b) != null;
    // Check the same 50 ms segments for playback and seeking, without
    // simulating the full four seconds on the first frame after contact.
    const drift = this.#runoutLimits.get(run) ?? { frame: 0, previous: contact, limit: WATER_RUNOUT_SECONDS };
    this.#runoutLimits.set(run, drift);
    const target = Math.ceil(Math.min(seconds, WATER_RUNOUT_SECONDS) * 20);
    while (drift.frame < target && drift.limit === WATER_RUNOUT_SECONDS) {
      const time = (drift.frame + 1) / 20;
      const next = poseAt(time);
      if (blocked(drift.previous, next)) {
        let low = drift.frame / 20, high = time;
        for (let i = 0; i < 12; i++) {
          const mid = (low + high) / 2;
          if (blocked(drift.previous, poseAt(mid))) high = mid;
          else low = mid;
        }
        drift.limit = low;
        break;
      }
      drift.previous = next;
      drift.frame++;
    }
    const limit = drift.limit;
    if (seconds <= limit || limit === WATER_RUNOUT_SECONDS) return poseAt(seconds);
    const stopped = poseAt(limit);
    return { ...stopped, ...(stopped.rpm !== undefined && { rpm: 0, cadence: 0 }),
      vForward: 0, vRight: 0, groundSpeed: 0, verticalSpeed: 0, rollRate: 0, pitchRate: 0, yawRate: 0 };
  }
}
