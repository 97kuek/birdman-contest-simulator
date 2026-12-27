import { trialById, timeTrialRace } from './time-trial.js';
import { boardingEnd } from './trainer-pilot.js';
import { aircraftDynamics, releaseState, CG_HEIGHT } from './aircraft-dynamics.js';
import { clamp, interpolate, STEPS_PER_SECOND } from './simulation.js';
import { advanceWake, createWake } from './ren-aerodynamics.js';
import { poweredFlightDynamics, wingFoldFraction } from './powered-flight.js';
import { ringRace } from './ring-race.js';
import { courseById } from './courses.js';
import { ringCrossing, strokeDemand, trialCgShift, trialPace, sprintBudget, needsRecovery, recoverSprint, availablePower, updateReserve, riderClimate, riderCriticalPower, reserveCapacityJ } from './ren-practice.js';
import { carryRotorSpin, coupledRotor } from './ren-rotor-motion.js';
import { riderReaction } from './ren-rider-motion.js';
import { wheelPose } from './ren-wheels.js';
import { advanceDrive, driveSnapshot, driveState, replayDrive, pedalPower, propTurnsPerCrank } from './ren-drive.js';
import { RAD_PER_RPM } from './units.js';
import { aircraftProfile } from './aircraft-profiles.js';
import { advanceControls, controlHistory, heldCommand, recordCommand, replayControl } from './control-travel.js';
import { aircraftShoreContact } from './shoreline.js';
import { cgShiftFromBody, referenceTiming, resolveOpening } from './pilot-shift.js';
import { trainerLaunch } from './trainer-launch.js';
import { rampWingMotion } from './ramp-wing.js';
import { poweredLaunch, SPINUP_SECONDS } from './powered-launch.js';
import { launchProfile } from './launch.js';
import { createContactQuery } from './contact-query.js';
import { lakeWaves, surfaceAt } from './lake-waves.js';
import { hullAtControls, geometryAt, landingMeasurement, projectRotor, rotorImpactFraction } from './water-contact.js';

export { BASE_DESIGN, QX25_DESIGN, REN_DESIGN, NAGOYA_DESIGN, RUDDER_LIMIT_DEG } from './aircraft-profiles.js';
export { referenceTiming } from './pilot-shift.js';
export { CG_HEIGHT } from './aircraft-dynamics.js';
export { LAUNCH, launchProfile, MAX_LAUNCH_HEADING_DEGREES, rampAt, RAMP_LENGTH } from './launch.js';
export { hull2D, WATER_RUNOUT_SECONDS, waterRunoutPose } from './water-contact.js';

export { STEPS_PER_SECOND };
const DT = 1 / STEPS_PER_SECOND;
export const SAMPLES_PER_SECOND = 20;
export const FLIGHT_LIMIT_SECONDS = 120;
const STEPS_PER_SAMPLE = STEPS_PER_SECOND / SAMPLES_PER_SECOND;
// Compensate round-off when a caller requests an exact integration boundary.
const STEP_ROUNDING_TOLERANCE = 1e-9;

// Switches used by the calibration experiments to isolate early-flight assumptions.
export const previousFactors = Object.freeze({ release: false, pilot: false, wind: false });

export function advanceState(state, rates, seconds, elevatorDeg, transferRider) {
  const next = {
    pathLength: state.pathLength + seconds * rates.pathLength, height: state.height + seconds * rates.height,
    u: state.u + seconds * rates.u, w: state.w + seconds * rates.w,
    leftTip: state.leftTip + seconds * rates.leftTip, rightTip: state.rightTip + seconds * rates.rightTip,
    leftTipRate: state.leftTipRate + seconds * rates.leftTipRate, rightTipRate: state.rightTipRate + seconds * rates.rightTipRate,
    elevatorDeg, pitch: state.pitch + seconds * rates.pitch, q: state.q + seconds * rates.q, bodyShift: state.bodyShift + seconds * rates.bodyShift,
    bank: state.bank + seconds * rates.bank, heading: state.heading + seconds * rates.heading,
    right: state.right + seconds * rates.right, forward: state.forward + seconds * rates.forward,
    v: state.v + seconds * rates.v, p: state.p + seconds * rates.p, r: state.r + seconds * rates.r,
  };
  if (state.boardingTime !== undefined && state.boardingTime < boardingEnd) next.boardingTime = state.boardingTime + seconds;
  if (state.nearWake !== undefined) next.nearWake = state.nearWake + seconds * rates.nearWake;
  if (state.downwash !== undefined) next.downwash = state.downwash + seconds * rates.downwash;
  if (state.omega !== undefined) {
    next.wake = advanceWake(state.wake, rates.wake, seconds);
    if (rates.shaft) {
      rates.shaft.step(state, next, rates, seconds, transferRider);
      return next;
    }
    Object.assign(next, advanceDrive(state, rates.shaftTorque, rates.watts, seconds));
  }
  transferRider?.(state, next, seconds);
  return next;
}

export function createFlight(design, hull, {
  ringCourse = false, courseId = 1, separationLag, instantRudder, observeWingFlow,
  contestOpening = true, waves = true, waveResponse, opening, releaseAttitude, releaseExperiment, riderMotion = true, rigidWing = false, release = true, pilot = true, wind = true, weather = 'reference', gustOffset = 0, push = 1, coast = 0, direction = 0,
  aircraftId = design.aircraftId ?? 'ryukai', firstLand, platformContact, runway, launch: preparedLaunch, releaseDrive, referenceControl: requestedReference = false, returnSeconds = referenceTiming.returnSeconds, onsetMetres = referenceTiming.onsetMetres,
} = {}) {
  if (!(returnSeconds > 0) || !Number.isFinite(returnSeconds) || !Number.isFinite(onsetMetres)) {
    throw new RangeError('Pilot return time must be positive and timing parameters must be finite.');
  }
  const profile = aircraftProfile(aircraftId, design);
  // The prescribed course and controller were reconstructed from Tatsumi telemetry.
  const referenceControl = requestedReference && aircraftId === 'ryukai';
  // Keep the reference pilot schedule and launch normal for release probes.
  if (releaseExperiment && (!referenceControl || direction !== 0)) {
    throw new RangeError('Release load experiments require the straight Tatsumi reference flight.');
  }
  design = profile.trainer ?? { ...design };
  const powered = profile.propulsion;
  const course = powered && ringCourse && !runway ? courseById(courseId) : null;
  const race = course && (course.trial ? timeTrialRace(course) : ringRace(course));
  const base = preparedLaunch ?? launchProfile(push, coast, direction, profile.deckClearance, profile.trainer ? profile.mass : undefined);
  const lake = !runway && waves && lakeWaves(weather, gustOffset, waveResponse);
  const waveFlow = lake?.airAt;
  const launch = powered && !preparedLaunch ? poweredLaunch(profile, base, weather, gustOffset, separationLag, !!course?.trial)
    : profile.trainer && release && !base.releaseMotion
      ? trainerLaunch(profile,base,{weather,gustOffset,waveFlow:waveFlow ?? null,wind,pilot,rigidWing}) : base;
  releaseDrive ??= launch.driveAt?.(SPINUP_SECONDS + launch.duration);
  const waveAir = waveFlow && waveResponse?.airMotion !== false;
  const damage = { departure: runway?.departure, waveFlow, separationLag, instantRudder, observeWingFlow };
  const { loadsAt, rates, location, prescribedCourse, inertia } = powered
    ? poweredFlightDynamics(profile, launch, weather, gustOffset, undefined, damage)
    : aircraftDynamics(design, launch, { aircraftId, waveFlow, opening: resolveOpening(opening), releaseExperiment, rigidWing, pilot, wind, weather, gustOffset, referenceControl, returnSeconds, onsetMetres,
    contestOpening: contestOpening && pilot && (aircraftId === 'ryukai' || aircraftId === 'custom') });
  const transferRider = powered && riderMotion ? riderReaction(profile, inertia) : undefined;
  let state = releaseState(launch, release, pilot, profile, releaseAttitude);
  if (launch.releaseGear) {
    const { pitch, height, q, w } = launch.releaseGear;
    Object.assign(state, { pitch, height, q, w });
    runway.departure.release(launch.releaseGear, inertia, location);
  }
  const climate = powered && riderClimate(weather, gustOffset);
  let recovering=false;
  let demand = powered?.power;
  let effort = course?.trial ? launch.launchPower ?? demand : demand;
  let watts = runway || course?.trial ? releaseDrive?.watts ?? demand : demand;
  if (powered) Object.assign(state, { ...launch.releaseWing, wake: launch.wake ?? createWake(0, launch.rotorMode === 'swirl'),
    ...driveState(releaseDrive ?? powered), workRate: watts, reserve: releaseDrive?.reserve ?? reserveCapacityJ });
  // Pre-spin and deck acceleration are compulsory. Their mechanical state
  // carries through release, but the player owns a separate airborne budget.
  if (course?.trial) state.reserve = sprintBudget;
  const rampWing = rigidWing || powered || launch.releaseMotion ? null : rampWingMotion(launch, state, loadsAt, DT);
  if (rampWing) Object.assign(state, rampWing.release);
  if (releaseExperiment?.freeLateral) {
    const { bank = 0, rollRate = 0, lateralVelocity = 0, yawRate = 0 } = releaseExperiment;
    if (![bank, rollRate, lateralVelocity, yawRate].every(Number.isFinite)) throw new RangeError('Release lateral state must be finite.');
    Object.assign(state, { bank, p: rollRate, v: lateralVelocity, r: yawRate });
  }
  state.rudderDeg = 0;
  let loads = loadsAt(state, 0);
  const pace = course?.trial && trialPace(aircraftId);
  let criticalPower = pace ? pace.critical : powered && riderCriticalPower(climate, loads.air.speed);
  let failure = null, wreckWater = null;
  const shoreContact = aircraftShoreContact(hull, firstLand);
  let origin = 0, step = 0, result = null, disqualified = null;
  const inputs = [], turnInputs = [], powerInputs = [];
  const driveTransitions = {};
  const endControls = {};
  const history = powered && controlHistory(inputs, turnInputs);

  const finished = () => result || disqualified || failure || race?.finished;
  const flightTime = () => failure?.t ?? disqualified?.t ?? result?.duration ?? step * DT;

  function wingPose(state, loads) {
    if (!loads.structure) return undefined;
    const { leftTwist, rightTwist, leftMoment, rightMoment, utilization } = loads.structure;
    return { leftTip: state.leftTip, rightTip: state.rightTip, leftTwist, rightTwist,
      leftMoment, rightMoment, limitMoment: loads.structure.limitMoment, utilization, failedSide: damage.failure?.side ?? null,
      ...(powered && { leftTension: loads.structure.leftTension, rightTension: loads.structure.rightTension }),
      leftTipRate: state.leftTipRate, rightTipRate: state.rightTipRate,
      ...(damage.failure && { foldFraction: wingFoldFraction(origin + step * DT, damage.failure) }) };
  }

  const waterHull = powered && !runway && hull.water;
  const body = waterHull || hull;
  const project = createContactQuery(body);
  const localSurface = (state, t) => surfaceAt(lake, location(state), t + (launch.windTimeOffset ?? 0));
  function contactShape(state, loads, t = origin + step * DT) {
    const wing = wingPose(state, loads);
    const shape = project(state.pitch, state.bank, state.rudderDeg, state.elevatorDeg, wing, loads.air.speed);
    if (waterHull) projectRotor(shape, waterHull.rotor, state);
    // Only leave the planar fast path when a crest can reach the airframe.
    if (!lake || state.height + Math.min(shape.bottom, shape.rotorFloor ?? Infinity) > lake.bound + .02) return shape;
    const geometry = hullAtControls(body, state.rudderDeg, state.elevatorDeg, wing, loads.air.speed);
    const local = geometryAt(state.pitch, geometry, state.bank, localSurface(state, t));
    return waterHull ? projectRotor(local, waterHull.rotor, state) : local;
  }

  function sample(t, state, loads, shape = contactShape(state, loads, t)) {
    const { pathLength, height, u, v, w, pitch, bank, bodyShift, elevatorDeg, rudderDeg, p, q, r } = state;
    const { heading, right, forward } = location(state);
    const { speed, headwind, updraft, beta } = loads.air;
    const track = prescribedCourse ? heading : heading + Math.atan2(v, u);
    // Reuse the contact geometry for the live distance call. Before the
    // tail clears the edge, the absolute distance would count backwards.
    const tail = !powered && landingMeasurement({ right, forward, heading }, shape, launch);
    return {
      t, pathLength, right, forward, gustOffset, heading, track, bank, ...(waveAir && { waveAir: true }),
      ...(!powered && { stallExcess:loads.stallExcess, tailDistance:tail.tailForward < launch.edgeForward ? 0 : tail.distance }),
      ...(profile.trainer && { boardingTime:t+(launch.releaseMotion?.boardingTime??0) }),
      ...(lake && { waveWeather: weather }), ...(!powered && { groundFactor: loads.groundFactor }),
      crosswind: powered ? loads.across - v : loads.air.crosswind,
      ...(powered && { windSurface: launch.windSurface, windTime: t + (launch.windTimeOffset ?? 0),
        ...(launch.rotorMode && { rotorMode: launch.rotorMode }),
        ...(runway?.departure?.wheelsAt(t) ?? wheelPose(launch.releaseTravel ?? 0, launch.speed, t)),
        ...driveSnapshot(state, pedalPower(watts, state.inputOmega, state.activation)),
        criticalPower, ...(course?.trial && { effort, recovering }), ...race?.snapshot() }),
      distance: powered ? pathLength : Math.hypot(right - launch.edgeRight, forward - launch.edgeForward), height, bottomHeight: runway ? Math.max(0, state.height + shape.bottom) : state.height + shape.bottom,
      pitch, speed, groundSpeed: Math.hypot(u, v), verticalSpeed: w, pitchRate: q, bodyShift, shift: course?.trial ? trialCgShift(bodyShift, profile) : cgShiftFromBody(bodyShift, profile, state.boardingTime), headwind, updraft,
      wing: wingPose(state, loads), rudderDeg, elevatorDeg, sideslipDeg: beta, rollRate: p, yawRate: r,
    };
  }

  let currentShape = contactShape(state, loads);
  const samples = [sample(0, state, loads, currentShape)];
  let clearance = samples[0].bottomHeight;

  function integrate(pilotInput, turnInput, withinStep = false) {
    // Fixed-step midpoint integration keeps the trajectory independent of display cadence.
    const t = origin + step * DT;
    let paceLoad;
    if (powered) {
      if (course?.trial) {
        // Pause the rider, leaving the propeller free to coast. The solver
        // owns the lockout even when no display frame sees the minimum.
        recovering = needsRecovery(state.reserve, recovering);
        if (recovering || race.landing) {
          effort = watts = paceLoad = 0;
        } else {
          const cadence = state.inputOmega / (propTurnsPerCrank * RAD_PER_RPM);
          // Charge the mean command before smoothing. Tapping sprint never
          // skips its cost or stores unavailable effort for the next stroke.
          const limit = availablePower(Infinity, state.reserve, DT, criticalPower, true);
          paceLoad = Math.min(limit, demand);
          effort += (paceLoad - effort) * -Math.expm1(-DT / .46);
          watts = Math.min(limit, strokeDemand(effort, state.crankAngle, cadence, powered.power));
        }
      } else {
        criticalPower = riderCriticalPower(climate, loads.air.speed);
        watts = availablePower(race ? race.power(demand, DT) : demand, state.reserve, DT, criticalPower);
      }
    }
    const changes = withinStep ? history : null;
    const controlsAt = (pose, seconds) => advanceControls(state, pose, pilotInput, turnInput, seconds, profile, changes, t);
    const advance = (derivative, seconds) => advanceState(state, derivative, seconds, undefined, transferRider);
    const midpoint = advance(rates(state, t, pilotInput, turnInput, loads, watts), DT / 2);
    if (powered) advanceControls(state, endControls, pilotInput, turnInput, DT, profile, changes, t, midpoint);
    else controlsAt(midpoint, DT / 2);
    const midRates = rates(midpoint, t + DT / 2, pilotInput, turnInput, undefined, watts);
    const next = advance(midRates, DT);
    if (powered) {
      next.elevatorDeg = endControls.elevatorDeg;
      next.rudderDeg = endControls.rudderDeg;
      next.reserve = pace ? recoverSprint(paceLoad, state.reserve, DT, pace, recovering)
        : updateReserve(next.workRate, state.reserve, DT, criticalPower);
    } else controlsAt(next, DT);
    step++;
    const nextTime = origin + step * DT;
    let nextLoads = loadsAt(next, nextTime, turnInput, watts);
    let nextShape = contactShape(next, nextLoads);
    let nextClearance = next.height + nextShape.bottom;
    const preImpactRoll = next.p;
    if (runway?.departure?.supportWheel(next, nextShape, nextClearance, watts, step * DT, state, DT)) {
      if (coupledRotor(launch.rotorMode)) carryRotorSpin(next, next.p - preImpactRoll);
      nextLoads = loadsAt(next, nextTime, turnInput, watts);
      nextShape = contactShape(next, nextLoads);
      nextClearance = next.height + nextShape.bottom;
      if (runway.departure.atWheel(next, nextShape)) nextClearance = Math.max(0, nextClearance);
    }
    // A runway launch starts with wheels exactly on the surface and moving away.
    let touching = runway ? nextClearance < -1e-8 : nextClearance <= 0 || clearance <= 0;
    let surfaceFraction = touching ? (clearance <= 0 ? 0 : clearance / (clearance - nextClearance)) : 1;
    function stateAt(f) {
      if (f === 1) return next;
      return controlsAt(interpolate(state, next, f), f * DT);
    }
    if ((waterHull || lake) && clearance > 0) {
      const during = lake ? f => localSurface(stateAt(f), t + f*DT) : undefined;
      const blade = waterHull ? rotorImpactFraction(waterHull.rotor, state, next, currentShape, nextShape, during) : Infinity;
      const from = state.height + (currentShape.bodyBottom ?? currentShape.bottom);
      const to = next.height + (nextShape.bodyBottom ?? nextShape.bottom);
      let bodyHit = to <= 0 ? from / (from - to) : Infinity;
      if (lake && to <= 0) {
        // A changing wave can switch the lowest vertex during the step.
        let low = 0, high = 1;
        for (let i = 0; i < 13; i++) {
          const f = (low + high) / 2, pose = stateAt(f), at = t + f * DT;
          const shape = contactShape(pose, loadsAt(pose, at, turnInput, watts), at);
          if (pose.height + (shape.bodyBottom ?? shape.bottom) <= 0) high = f;
          else low = f;
        }
        bodyHit = high;
      }
      touching = Math.min(blade, bodyHit) <= 1;
      surfaceFraction = Math.min(1, blade, bodyHit);
    }
    // Compare events on the same substep so a later overload cannot erase a landing.
    let breakFraction = Infinity;
    if (!damage.failure && loads.structure?.utilization >= 1) breakFraction = 0;
    else if (!damage.failure && nextLoads.structure?.utilization >= 1) {
      let low = 0, high = 1;
      for (let i = 0; i < 14; i++) {
        const mid = (low + high) / 2;
        const usage = loadsAt(stateAt(mid), t + mid * DT, turnInput, watts).structure.utilization;
        if (usage >= 1) high = mid;
        else low = mid;
      }
      breakFraction = high;
    }
    const fraction = Math.min(surfaceFraction, breakFraction);
    const hit = stateAt(fraction);
    const hitTime = t + fraction * DT;
    const hitLoads = fraction === 1 ? nextLoads : loadsAt(hit, hitTime, turnInput, watts);
    if (shoreContact || platformContact || runway) {
      const wheelClearance = powered ? profile.deckClearance + CG_HEIGHT : 0;
      const from = { wheelClearance, ...location(state), height: state.height, pitch: state.pitch, bank: state.bank, wing: wingPose(state, loads) };
      const to = { ...location(hit), height: hit.height, pitch: hit.pitch, bank: hit.bank, wing: wingPose(hit, hitLoads) };
      const shore = shoreContact?.(from, to) ?? Infinity;
      const platform = platformContact?.(from, to) ?? Infinity;
      const exit = runway?.exitFraction(from, to) ?? Infinity;
      const first = Math.min(shore, platform, exit);
      if (first <= 1) {
        const contactTime = t + fraction * first * DT;
        const contactState = stateAt(fraction * first);
        disqualified = sample(contactTime, contactState, loadsAt(contactState, contactTime, turnInput, watts));
        if (first === exit) disqualified.contactReason = 'off-runway';
        else if (platform <= shore) disqualified.contactReason = 'platform-contact';
        return;
      }
    }
    if (breakFraction < surfaceFraction || (!touching && breakFraction <= 1)) {
      failure = sample(hitTime, hit, hitLoads);
      failure.wing.failedSide = hitLoads.structure.failedSide;
      if (powered) {
        const { failureMode, leftSupport, rightSupport, supportCapacity } = hitLoads.structure;
        Object.assign(failure.wing, { failureMode, leftSupport, rightSupport, supportCapacity });
        state = hit;
        loads = hitLoads;
        currentShape = contactShape(hit, hitLoads, hitTime);
        clearance = hit.height + currentShape.bottom;
        origin = hitTime;
        step = 0;
        failure.wing.foldFraction = 0;
      }
      return;
    }
    if (course?.trial && !damage.failure && !race.finished) {
      race.step(location(state),location(hit),t,hitTime);
      if(touching) race.land();
    } else if (course && !race.finished && !damage.failure) {
      const crossing = ringCrossing(race.leg, { ...location(state), height: state.height },
        { ...location(hit), height: hit.height }, courseId);
      if (crossing) race.cross(crossing, t + crossing.fraction * (hitTime - t));
    }
    // At 20 Hz a complete pedal restart can fit between two snapshots.
    // Retain only transient drivetrain points at the full physics rate.
    if (powered && !runway && !damage.failure &&
        (state.activation !== hit.activation || state.inputOmega !== state.omega || hit.inputOmega !== hit.omega)
        && (state.inputOmega > 0 || hit.inputOmega > 0)) {
      const trace = driveTransitions[samples.length - 1] ??= [];
      if (t > (trace.at(-1) ?? samples.at(-1)).t) trace.push({ t, ...driveSnapshot(state) });
      if (!touching && step % STEPS_PER_SAMPLE) trace.push({ t: nextTime, ...driveSnapshot(next) });
    }
    if (touching) {
      const shape = contactShape(hit, hitLoads, hitTime);
      hit.height = -shape.bottom;
      const last = sample(hitTime, hit, hitLoads, shape);
      if (runway) {
        // Retain the elastic momentum across the flight / wheel boundary.
        if (last.wing) Object.assign(last.wing, { leftTipRate: hit.leftTipRate, rightTipRate: hit.rightTipRate });
        Object.assign(last, { contactSide: shape.contactSide, contactAft: shape.contactAft });
        samples.push(last);
        result = { samples, duration: last.t, touchdownWake: hit.wake };
        return;
      }
      const { distance, ...positions } = landingMeasurement(last, shape, launch);
      if (firstLand?.(positions.contactRight, positions.contactForward, positions.contactRight, positions.contactForward) != null) {
        disqualified = last;
        return;
      }
      if (lake) last.contactLevel = shape.contactLevel;
      if (shape.propellerContact) last.propellerContact = true;
      if (powered && last.wing) {
        const { leftSupport, rightSupport, supportCapacity } = hitLoads.structure;
        Object.assign(last.wing, { leftSupport, rightSupport, supportCapacity });
        last.airWeather = weather;
        last.crosswind = hitLoads.across - hit.v;
      }
      Object.assign(last, { aircraftId, ...(profile.trainer && { design }), airborneLiftN: (hitLoads.lift ?? hitLoads.wingLift ?? 0) * Math.cos(hit.bank), contactSide: shape.contactSide, contactAft: shape.contactAft });
      if (damage.failure) {
        wreckWater = { samples: [last], duration: last.t, weather };
        return;
      }
      samples.push(last);
      result = { ...positions, aircraftId, weather, gustOffset, launch, design, samples, inputs, turnInputs, duration: last.t, distance: powered ? last.pathLength : distance,
        ...(powered && { powerInputs, driveTransitions }) };
      return;
    }
    state = next;
    loads = nextLoads;
    clearance = nextClearance;
    currentShape = nextShape;
    if (!damage.failure && step % STEPS_PER_SAMPLE === 0) samples.push(sample(nextTime, state, loads, nextShape));
  }
  return {
    samples, rampWingAt: rampWing?.at,
    // Retain an airborne replay when the trial ends outside the course.
    trialRun() {
      if (!course?.trial || !race.finished || result) return result;
      const last=this.current(), trace=samples.slice();
      if(last.t>trace.at(-1).t) trace.push(last);
      return {aircraftId,weather,gustOffset,launch,design,samples:trace,duration:last.t,distance:last.pathLength,
        inputs,turnInputs,powerInputs,driveTransitions,airborneEnd:true};
    },
    // The legacy powered ring course still has an airborne finish.
    coastAfterFinish(seconds) {
      if (course?.trial || !race?.finished) return null;
      const end = race.snapshot().splits.at(-1).elapsed + clamp(seconds,0,3);
      demand = powered.power;
      while (origin + (step+1)*DT <= end && !result && !disqualified && !failure) integrate(0,0);
      return this.current();
    },
    wreckAt(seconds) {
      if (!failure || !powered) return null;
      damage.failure ??= { side: failure.wing.failedSide, time: failure.t };
      demand = 0;
      while (step < Math.floor(Math.min(10, seconds) / DT) && !wreckWater && !disqualified) integrate(0, 0);
      return { sample: disqualified ?? wreckWater?.samples.at(-1) ?? sample(origin + step*DT,state,loads),
        water: wreckWater, blocked: !!disqualified };
    },
    get result() { return result; },
    get failure() { return failure; },
    get disqualified() { return disqualified; },
    get time() { return flightTime(); },
    current() { return failure ?? disqualified ?? result?.samples.at(-1) ?? sample(step * DT, state, loads, currentShape); },
    advanceTo(seconds, pilotInput = 0, turnInput = 0, pedalWatts = powered?.power) {
      if (powered && (!Number.isFinite(seconds) || !Number.isFinite(pedalWatts) || pedalWatts < 0 || pedalWatts > powered.power * 2)) {
        throw new RangeError('Powered flight requires finite time and zero to twice design power.');
      }
      const target = Math.floor((powered ? seconds : Math.min(seconds, FLIGHT_LIMIT_SECONDS)) * STEPS_PER_SECOND + STEP_ROUNDING_TOLERANCE);
      if (finished() || target < step) return;
      const start = step * DT;
      turnInput = clamp(turnInput, -1, 1);
      pilotInput = clamp(pilotInput, -1, 1);
      // Controls are held up to the supplied time. Keep fractional edges
      // even when several sensor samples arrive inside one physics tick.
      let withinStep = false;
      if (powered) {
        const until = Math.abs(seconds * STEPS_PER_SECOND - target) <= STEP_ROUNDING_TOLERANCE ? target * DT : seconds;
        if (until <= history.time) return;
        withinStep = history.record(start, until, pilotInput, turnInput);
      }
      if (target === step) return;
      demand = pedalWatts;
      const turnDegrees = turnInput * profile.rudderLimitDeg;
      if (!profile.rudderControl && turnDegrees !== state.rudderDeg) {
        state.rudderDeg = turnDegrees;
        currentShape = contactShape(state, loads);
        clearance = state.height + currentShape.bottom;
      }
      if (withinStep) integrate(pilotInput, turnInput, true);
      while (step < target && !finished()) integrate(pilotInput, turnInput);
      const end = flightTime();
      if (powered) {
        recordCommand(powerInputs, 'watts', demand, start, end);
        if (finished()) history.trim(end);
      } else {
        if (pilotInput) recordCommand(inputs, 'direction', pilotInput, start, end);
        if (turnInput) recordCommand(turnInputs, 'direction', turnInput, start, end);
      }
      if (!powered && !finished() && step >= FLIGHT_LIMIT_SECONDS * STEPS_PER_SECOND) {
        throw new Error('Flight did not reach the water within the simulation window.');
      }
    },
  };
}

export function simulateFlight(design, hull, options) {
  const flight = createFlight(design, hull, { ...options, referenceControl: true });
  flight.advanceTo(FLIGHT_LIMIT_SECONDS);
  return flight.result;
}

export function poseAt(run, t) {
  if (t >= run.duration) return run.samples.at(-1);
  const profile = aircraftProfile(run.aircraftId,run.design);
  const time = Math.max(0, t);
  const power = profile.propulsion && (heldCommand(run.powerInputs, time)?.watts ?? profile.propulsion.power);
  const i = t <= 0 ? 0 : Math.min(Math.floor(t * SAMPLES_PER_SECOND), run.samples.length - 2);
  const a = run.samples[i];
  const rudderDeg = profile.rudderControl
    ? replayControl(a.rudderDeg ?? 0, a.t, time, run.turnInputs ?? [], profile.rudderLimitDeg, profile.rudderControl)
    : (heldCommand(run.turnInputs, time)?.direction ?? 0) * profile.rudderLimitDeg;
  const wattsAt = (reserve, cadence, activation) => {
    const available = a.reserve == null ? power : availablePower(power, reserve, DT, a.criticalPower, !!trialById(a.courseId));
    return cadence === undefined ? available : pedalPower(available, cadence * propTurnsPerCrank * RAD_PER_RPM, activation);
  };
  if (t <= 0) return { ...a, rudderDeg, ...(profile.propulsion && !trialById(a.courseId) && { watts: wattsAt(a.reserve, a.cadence, a.activation) }) };

  const b = run.samples[i + 1], fraction = (t - a.t) / (b.t - a.t);
  const elevatorDeg = replayControl(a.elevatorDeg, a.t, t, run.inputs ?? [], profile.elevatorLimitDeg, profile.elevatorControl);
  const blend = fields => interpolate(a, b, fraction, fields);
  const pose = { t, ...(a.waveAir && { waveAir: true }), gustOffset: run.gustOffset ?? 0, ...blend(['right', 'forward', 'heading', 'bank', 'track']) };
  if (a.waveWeather) pose.waveWeather = a.waveWeather;
  if (a.groundFactor !== undefined) pose.groundFactor = a.groundFactor + fraction * (b.groundFactor - a.groundFactor);
  if (a.crosswind !== undefined) pose.crosswind = a.crosswind + fraction * (b.crosswind - a.crosswind);
  if (profile.propulsion) {
    // Rotor phase stays unwrapped. Trials record actual stroke power.
    let from = a, to = b;
    for (const point of run.driveTransitions?.[i] ?? []) {
      if (time < point.t) { to = point; break; }
      from = point;
    }
    replayDrive(pose, from, to, time);
    if (a.frontWheelAngle !== undefined) Object.assign(pose, blend(['frontWheelAngle', 'rearWheelAngle', 'frontRimSpeed', 'rearRimSpeed']));
    if (a.frontCompression != null || b.frontCompression != null) {
      for (const key of ['frontCompression', 'rearCompression'])
        pose[key] = (a[key] ?? 0) * (1 - fraction) + (b[key] ?? 0) * fraction;
    }
    if (a.rotorMode) pose.rotorMode = a.rotorMode;
    pose.windSurface = a.windSurface;
    pose.windTime = time + (run.launch?.windTimeOffset ?? 0);
    if (a.reserve !== undefined) Object.assign(pose, { courseLeg: a.courseLeg, courseTime: a.courseTime });
    if (trialById(a.courseId)) {
      for (const key of ['courseId','splits','turnAt','turnSide','approachSide','criticalPower','recovering']) pose[key]=a[key];
      Object.assign(pose, blend(['watts','effort']));
    } else pose.watts = wattsAt(pose.reserve, pose.cadence, pose.activation);
  }
  const wing = a.wing && b.wing ? interpolate(a.wing, b.wing, fraction, [
    'leftTip', 'rightTip', 'leftTwist', 'rightTwist', 'leftMoment', 'rightMoment', 'utilization',
  ]) : undefined;
  if (wing) wing.failedSide = null;
  if (wing && a.wing.leftTipRate !== undefined && b.wing.leftTipRate !== undefined)
    Object.assign(wing, interpolate(a.wing, b.wing, fraction, ['leftTipRate', 'rightTipRate']));
  if (wing && a.wing.leftTension !== undefined && b.wing.leftTension !== undefined)
    Object.assign(wing, interpolate(a.wing, b.wing, fraction, ['leftTension', 'rightTension']));
  const motion = blend([
    'sideslipDeg', 'rollRate', 'pitchRate', 'yawRate', 'distance', 'pathLength', 'height', 'bottomHeight',
    'pitch', 'speed', 'groundSpeed', 'verticalSpeed', 'bodyShift', 'shift', 'headwind', 'updraft',
  ]);
  if (a.stallExcess !== undefined) motion.stallExcess = a.stallExcess + fraction * (b.stallExcess-a.stallExcess);
  if (a.bodyShift === undefined) motion.bodyShift = undefined;
  return { ...pose, wing, rudderDeg, elevatorDeg, ...motion };
}
