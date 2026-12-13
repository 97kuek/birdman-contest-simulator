import { controlHistory } from '../domain/control-travel.js';
import { clamp, interpolate } from '../domain/simulation.js';
import { aircraftProfile } from '../domain/aircraft-profiles.js';
import { createFlight, STEPS_PER_SECOND } from '../domain/flight.js';
import { groundFrame, levelRunwayTrack, wingState, poweredGroundRoll, SPINUP_SECONDS } from '../domain/powered-launch.js';
import { coupledRotor } from '../domain/ren-rotor-motion.js';
import { driveSnapshot, driveState } from '../domain/ren-drive.js';
import { GRAVITY } from '../domain/units.js';
import { advanceCatcherApproach, isOnPavement, runwayLength as length, runwayHalfWidth as halfWidth, runwayVerge as verge } from '../domain/runway-support.js';
import { createRunwayDeparture } from '../domain/runway-departure.js';
import { startForward, starterForce, startersReleased } from '../domain/runway-roll.js';
import { createLandingRoll } from '../domain/runway-rollout.js';
import { flightRotorMode, rampSample } from './flight-session.js';

const profile = aircraftProfile('ren');
const stepSeconds = 1 / STEPS_PER_SECOND;

// The centre of the running gear defines the lane. The 32.2 m wing is wider
// than the paved strip even when the aircraft is on the centreline.
function exitFraction(from, to) {
  let fraction = Infinity;
  for (const [key, low, high] of [['forward', -verge, length + verge], ['right', -halfWidth - verge, halfWidth + verge]]) {
    if (to[key] < low || to[key] > high) {
      const edge = to[key] < low ? low : high;
      fraction = Math.min(fraction, (edge - from[key]) / (to[key] - from[key]));
    }
  }
  return fraction;
}

export function createRunwayTrial(hull, weather = 'calm', gustOffset = 0, {
  preSpin = false, rotorMode: requested, riderMotion, wingStagger, lineTakeupN,
  departurePullN, departureStiffness, omitCamber, omitYawDamping, instantRudder, rollout,
} = {}) {
  const rotorMode = flightRotorMode(requested);
  const track = levelRunwayTrack(profile, 0, startForward, 0);
  if (rotorMode) track.rotorMode = rotorMode;
  const departure = createRunwayDeparture(profile, departurePullN, departureStiffness, omitCamber);
  const rolling = poweredGroundRoll(profile, track, weather, gustOffset, undefined, {
    departure, riderMotion, starterForce: s => starterReleasedAt == null ? starterForce(s) : 0,
  });
  let state = rolling.initialState(preSpin ? -SPINUP_SECONDS : 0);
  let phase = 'roll', reason, duration = null, flight, touchdown, landingRoll, takeoffTravel;
  let rollInputs;
  let approachTeam = null, nextCrewSample = 1;
  let starterReleasedAt = null, starterReleaseForward = null;
  function starterStatus() {
    const starterAttached = starterReleasedAt === null;
    return { starterAttached, starterReleasedAt, starterReleaseForward,
      liftOffAt: departure.liftOff ? duration + departure.liftOff.seconds : null,
      liftOffForward: departure.liftOff ? startForward + takeoffTravel + departure.liftOff.forwardTravel : null,
      starterForceN: starterAttached ? starterForce(state) : 0 };
  }
  function releaseStarters(frame = state) {
    if (starterReleasedAt !== null) return;
    starterReleasedAt = frame.t;
    starterReleaseForward = startForward + frame.travel;
  }
  function groundPose(frame = state, crew = starterStatus()) {
    const t = Math.max(0, frame.t);
    const pose = rampSample({ ...track, rampSampleAt: () => frame }, weather, t, gustOffset, profile, frame.t);
    const wheelLoad = Math.max(0, frame.wheelSupport / (profile.mass * GRAVITY));
    // The fairing is above the wheels. Use wheel clearance for the GPS
    // during spin-up as well as during the roll, without moving the CG.
    const { frontLoadN, rearLoadN, frontCompression, rearCompression } = frame;
    return { ...pose, ...crew, wheelLoad, t, bank: 0, bottomHeight: frame.wheelGap,
      height: frame.height, pitch: frame.pitch, verticalSpeed: frame.w, pitchRate: frame.q,
      frontLoadN, rearLoadN,
      frontCompression, rearCompression, pathLength: frame.travel, distance: frame.travel };
  }
  const initialCrew = starterStatus();
  const held = [groundFrame(state)];
  const onGround = groundPose(held[0], initialCrew);
  if (preSpin) {
    const steps = Math.round(SPINUP_SECONDS / stepSeconds);
    for (let i = 0; i < steps; i++) {
      state = rolling.advance(state, stepSeconds, 300, true);
      held.push(groundFrame(state));
    }
    state.t = held.at(-1).t = 0;
  }
  let sample = groundPose();

  function onGroundAt(spinSeconds) {
    if (!preSpin || spinSeconds <= 0) return onGround;
    const index = spinSeconds >= SPINUP_SECONDS ? held.length - 1 : spinSeconds / stepSeconds;
    const low = Math.floor(index), a = held[low], b = held[Math.min(low + 1, held.length - 1)];
    const frame = interpolate(a, b, index - low);
    return groundPose(frame, initialCrew);
  }

  function abort(cause) {
    phase = 'aborted';
    reason = cause;
  }

  function advanceWheels(watts, dt, steps = 1) {
    let next = state;
    if (phase === 'rollout') next = landingRoll.coast(state, dt);
    else for (let i = 0; i < steps; i++) {
      next = rolling.advance(next, dt, watts);
      if (starterReleasedAt == null && startersReleased(next)) releaseStarters(next);
    }
    const distance = next.travel - state.travel;
    const direction = phase === 'rollout' ? sample.track : track.heading;
    const df = distance * Math.cos(direction), dx = distance * Math.sin(direction);
    const from = sample;
    const end = { forward: from.forward + df, right: from.right + dx };
    const fraction = exitFraction(sample, end);
    if (fraction <= 1) {
      for (const key of ['travel', 't', 'propellerAngle', 'crankAngle', 'speed', 'omega', 'inputOmega', 'activation', 'reserve', 'watts'])
        next[key] = state[key] + fraction * (next[key] - state[key]);
    }
    state = next;
    sample = phase === 'rollout' ? { ...from, ...driveSnapshot(state), t: state.t, windTime: state.t,
      pathLength: state.travel, verticalSpeed: 0, bottomHeight: 0 } : groundPose();
    sample.forward = from.forward + df * Math.min(1, fraction);
    sample.right = from.right + dx * Math.min(1, fraction);
    if (fraction <= 1) abort('off-runway');
  }

  function rollStep(watts) {
    // Resolve a lightly loaded axle at 240 Hz: a pedal stroke can
    // lift and reload it within a fraction of the visual lift-off cue.
    const steps = state.wheelSupport < .25 * profile.mass * GRAVITY ? 2 : 1;
    advanceWheels(watts, stepSeconds / steps, steps);
    if (phase === 'aborted') return;
    if (state.wheelSupport > 0 || state.wheelGap <= 0) return;
    releaseStarters();
    duration = state.t;
    takeoffTravel = state.travel;
    const launch = { ...levelRunwayTrack(profile, sample.right, sample.forward, 0), rotorMode,
      speed: state.speed, releaseTravel: takeoffTravel, releaseGear: state,
      releaseWing: wingState(state), wake: state.wake, windTimeOffset: duration };
    flight = createFlight(profile.design, hull, { weather, gustOffset, riderMotion, instantRudder, launch, releaseDrive: sample, runway: { exitFraction, departure } });
    phase = 'flight';
  }

  function approachingCatchers(air) {
    // Consume the same recorded physics steps even when the display skips
    // the approach. A partial step previews the pose without committing it.
    for (; nextCrewSample < flight.samples.length; nextCrewSample++) {
      const point = flight.samples[nextCrewSample];
      if (departure.liftOff && point.t > departure.liftOff.seconds)
        approachTeam = advanceCatcherApproach(approachTeam, point, point.t - flight.samples[nextCrewSample - 1].t, wingStagger);
    }
    const remainder = air.t - flight.samples[nextCrewSample - 1].t;
    return remainder > 0 && departure.liftOff && air.t > departure.liftOff.seconds
      ? advanceCatcherApproach(approachTeam, air, remainder, wingStagger) : approachTeam;
  }

  function beginRollout() {
    touchdown = sample;
    // Large lateral contacts belong to a wing rather than the wheels.
    if (Math.abs(sample.contactSide) <= .5 && Math.abs(sample.contactAft) > 1.5) {
      abort('ground-strike');
      return;
    }
    phase = 'rollout';
    rollInputs = controlHistory([], [], touchdown.t);
    landingRoll = createLandingRoll(hull, touchdown, weather, gustOffset, {
      lineTakeupN, omitCamber, omitYawDamping, instantRudder, ...rollout, wake: flight.result.touchdownWake,
    });
    sample = { ...touchdown };
    landingRoll(sample, 0);
    state = { t: sample.t, speed: sample.groundSpeed, travel: 0,
      ...driveState(sample), reserve: sample.reserve, watts: 0 };
  }

  function rolloutStep(dt, pitch, rudder, changes) {
    const before = state.t;
    advanceWheels(0, dt);
    sample.pathLength += touchdown.pathLength;
    sample.distance = sample.pathLength;
    const stopped = landingRoll(sample, state.t - before, pitch, rudder, changes);
    if (coupledRotor(rotorMode)) Object.assign(state, driveState(sample));
    state.speed = sample.groundSpeed;
    if (phase === 'rollout' && stopped) phase = 'landed';
  }

  return {
    onGround, onGroundAt,
    get duration() { return duration; },
    advance(elapsed, pitch = 0, rudder = 0, watts = 300) {
      if (![elapsed, pitch, rudder, watts].every(Number.isFinite) || elapsed < 0 || watts < 0 || watts > 2 * profile.propulsion.power)
        throw new RangeError('Invalid runway trial time or control input.');
      while (phase === 'roll' && state.t + stepSeconds <= elapsed + 1e-9) rollStep(watts);
      if (phase === 'flight') {
        flight.advanceTo(elapsed - duration, pitch, rudder, watts);
        const air = flight.current();
        const crew = approachingCatchers(air);
        sample = { ...air, ...starterStatus(), ...(crew && { catchers: crew }), t: duration + air.t,
          pathLength: takeoffTravel + air.pathLength, distance: takeoffTravel + air.pathLength };
        if (flight.disqualified) abort('off-runway');
        else if (flight.failure) abort('structural-failure');
        else if (flight.result) beginRollout();
      }
      if (phase === 'rollout' && elapsed > rollInputs.time) {
        pitch = clamp(pitch, -1, 1);
        rudder = clamp(rudder, -1, 1);
        // The first physics tick may straddle several display inputs.
        let changes = rollInputs.record(state.t, elapsed, pitch, rudder) ? rollInputs : null;
        while (phase === 'rollout' && state.t + stepSeconds <= elapsed + 1e-9) {
          const { substeps } = landingRoll;
          for (let i = 0; i < substeps && phase === 'rollout'; i++)
            rolloutStep(stepSeconds / substeps, pitch, rudder, changes);
          changes = null;
        }
      }
      const visiblePhase = phase === 'flight' && !departure.liftOff ? 'roll' : phase;
      return { phase: visiblePhase, sample, ...(phase === 'landed' && { onPavement: isOnPavement(sample.right, sample.forward) }), ...(reason && { reason }) };
    },
  };
}
