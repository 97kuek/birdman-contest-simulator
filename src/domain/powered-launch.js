import { clamp, interpolate } from './simulation.js';
// Platform crews hold pitch along the sloped deck. On a runway the
// axle reactions determine pitch and heave. All times are relative to GO.
import { ROLLING_COEFFICIENT } from './ren-wheels.js';
import { runwayRoll } from './runway-roll.js';
import { GRAVITY } from './units.js';
import { gripBend, lineLength, weightPerMetre } from './recovery-line.js';
import { wingGripSpan } from './runway-support.js';
import { sparAt, spanRatio, lineBend, dryWing, renBendStiffness, REN_STRUCTURE } from './ren-wing.js';
import { releaseState } from './aircraft-dynamics.js';
import { RAMP_LENGTH } from './launch.js';
import { advanceWake, createWake } from './ren-aerodynamics.js';
import { poweredFlightDynamics } from './powered-flight.js';
import { paceWatts, reserveCapacityJ, availablePower, updateReserve, riderClimate, riderCriticalPower } from './ren-practice.js';
import { advanceDrive, driveSnapshot, pedalPower } from './ren-drive.js';

export const SPINUP_SECONDS = 4.1;
const STEP = 1 / 60;
const MAX_PUSH_N = 75;

const HANDOFF_TRAVEL = 7.6;

// Only the integrator and the airborne handoff need the panel wake.
export function groundFrame({ wake, ...frame }) {
  return frame;
}

function sampleAt(samples, key, value) {
  if (value <= samples[0][key]) return samples[0];
  let low = 0, high = samples.length - 1;
  if (value >= samples[high][key]) return samples[high];
  while (high - low > 1) {
    const mid = (low + high) >>> 1;
    if (samples[mid][key] <= value) low = mid;
    else high = mid;
  }
  const a = samples[low], b = samples[high];
  return interpolate(a, b, (value - a[key]) / (b[key] - a[key]));
}

// With zero remaining deck length the reference point is the start of a
// level track, so positive wheel travel advances from that point.
export function levelRunwayTrack(profile, right, forward, heading) {
  return { windSurface: 'runway', edgeRight: right - profile.releaseWheelAft * Math.sin(heading),
    edgeForward: forward - profile.releaseWheelAft * Math.cos(heading), edgeHeight: 0,
    heading, rightStep: Math.sin(heading), forwardStep: Math.cos(heading), dropStep: 0,
    deckClearance: profile.deckClearance, length: 0, pushed: 0, push: 0,
    duration: 0, windTimeOffset: 0, speed: 0 };
}

// Displacements are relative to the loaded flight outline, not a straight spar.
export function parkedWing(profile, pullN = 0) {
  const scale = spanRatio(profile);
  const tip = -REN_STRUCTURE.trimTip - (dryWing.heave * scale * GRAVITY + lineBend * pullN) / renBendStiffness(profile.mass, GRAVITY, scale);
  return { leftTip: tip, rightTip: tip, leftTipRate: 0, rightTipRate: 0 };
}

export function wingState(s) {
  return { leftTip: s.leftTip, rightTip: s.rightTip, leftTipRate: s.leftTipRate, rightTipRate: s.rightTipRate };
}

function advanceWing(s, mid, rate, dt) {
  return { leftTip: s.leftTip + dt * mid.leftTipRate, rightTip: s.rightTip + dt * mid.rightTipRate,
    leftTipRate: s.leftTipRate + dt * rate.leftTipRate, rightTipRate: s.rightTipRate + dt * rate.rightTipRate };
}

export function poweredGroundRoll(profile, base, weather, gustOffset, windField, { separationLag, departure, starterForce, riderMotion } = {}) {
  const dynamics = poweredFlightDynamics(profile, base, weather, gustOffset, windField, { ground: starterForce ? 'guided' : true, separationLag, departure });
  const runway = starterForce && runwayRoll(profile, dynamics.inertia, ROLLING_COEFFICIENT, starterForce, riderMotion);
  const climate = riderClimate(weather, gustOffset);
  const reference = releaseState(base, true, true, profile);
  const horizontal = Math.hypot(base.rightStep, base.forwardStep);
  const pushed = Math.min(HANDOFF_TRAVEL, base.pushed);
  function initialState(t = 0) {
    const pullN = departure?.lineForceAt(t) ?? 0;
    const wing = parkedWing(profile, pullN);
    let cordWeight = 0;
    if (base.windSurface === 'runway') {
      // A low attachment leaves some cord on the pavement. Solve the
      // unloaded equilibrium before spin-up so no artificial bounce starts.
      const compliance = gripBend / renBendStiffness(profile.mass, GRAVITY);
      const height = profile.deckClearance + sparAt(wingGripSpan, wing.leftTip);
      const hanging = height / (1 + weightPerMetre * gripBend * compliance);
      cordWeight = weightPerMetre * Math.min(lineLength, hanging);
      wing.leftTip -= cordWeight * compliance;
      wing.rightTip -= cordWeight * compliance;
    }
    const wheelSupport = profile.mass * GRAVITY + 2 * (pullN + cordWeight);
    return { ...wing, ...runway?.park(wheelSupport), wake: createWake(0, base.rotorMode === 'swirl'), t, speed: 0, travel: 0,
      omega: 0, inputOmega: 0, propellerAngle: 0, crankAngle: 0, workRate: 0, activation: 0,
      reserve: reserveCapacityJ, watts: 0, wheelSupport };
  }
  function forces(s, watts, held = false) {
    const remaining = (base.length ?? RAMP_LENGTH) - s.travel;
    const state = { ...reference, ...wingState(s), supportedNormal: GRAVITY, wake: s.wake, omega: s.omega, propellerAngle: s.propellerAngle,
      inputOmega: s.inputOmega, height: reference.height + remaining * base.dropStep,
      forward: reference.forward - remaining * base.forwardStep, right: reference.right - remaining * base.rightStep,
      u: s.speed * horizontal, w: -s.speed * base.dropStep };
    if (runway) Object.assign(state, { height: s.height, pitch: s.pitch, q: s.q, w: s.w, supportedNormal: undefined });
    const loads = dynamics.loadsAt(state, s.t);
    const rate = dynamics.rates(state, s.t, 0, 0, loads, watts);
    if (runway) return { ...rate, airspeed: loads.air.speed, axes: loads.axes, acceleration: rate.u + starterForce(s) / profile.mass };
    const buildup = .15 + .85 * Math.min(1, s.travel / 3);
    const push = MAX_PUSH_N * buildup * base.push * clamp((pushed - s.travel) / 1.5, 0, 1);
    return { wake: rate.wake, airspeed: loads.air.speed, shaftTorque: rate.shaftTorque,
      ...dynamics.inertia.groundResponse(rate, push, ROLLING_COEFFICIENT, horizontal, base.dropStep, held) };
  }
  function advance(s, dt, demand, held = false, start = forces(s, s.watts, held)) {
    const critical = riderCriticalPower(climate, start.airspeed);
    const request = availablePower(demand, s.reserve, dt, critical);
    const mid = { ...s, ...advanceWing(s, s, start, dt/2), wake: advanceWake(s.wake, start.wake, dt/2), t: s.t + dt/2,
      ...advanceDrive(s, start.shaftTorque, request, dt/2),
      speed: held ? 0 : Math.max(0, s.speed + start.acceleration * dt/2), travel: s.travel + s.speed * dt/2 };
    if (runway) {
      mid.pitch += s.q * dt/2;
      mid.height += s.w * dt/2;
    }
    const rate = forces(mid, request, held);
    const drive = advanceDrive(s, rate.shaftTorque, request, dt);
    const motion = runway ? runway.step(s, mid, rate, dt, held, drive) : {
      wheelSupport: Math.max(0, rate.support), speed: held ? 0 : Math.max(0, s.speed + rate.acceleration * dt),
      travel: s.travel + mid.speed * dt };
    return { ...advanceWing(s, mid, rate, dt), ...motion, ...drive, t: s.t + dt, wake: advanceWake(s.wake, rate.wake, dt),
      reserve: updateReserve(drive.workRate, s.reserve, dt, critical), watts: pedalPower(request, drive.inputOmega, drive.activation) };
  }
  return { initialState, forces, advance };
}

export function poweredLaunch(profile, base, weather, gustOffset, separationLag, trial=false) {
  // Spin up against the crew at 300 W. Only after GO does the trial rider
  // sprint. The drive integrates actual work, including the torque limit.
  const launchPower = trial ? paceWatts.sprint : 300;
  const groundRoll = poweredGroundRoll(profile, base, weather, gustOffset, undefined, { separationLag });
  const pushed = Math.min(HANDOFF_TRAVEL, base.pushed);
  let s = groundRoll.initialState(-SPINUP_SECONDS);
  const samples = [groundFrame(s)];
  while (s.t < 0) {
    s = groundRoll.advance(s, Math.min(STEP, -s.t), 300, true);
    samples.push(groundFrame(s));
  }
  const go = samples.length - 1;
  let start = groundRoll.forces(s, s.watts);
  const acceleration = start.acceleration;
  for (;;) {
    const next = groundRoll.advance(s, STEP, launchPower, false, start);
    const end = groundRoll.forces(next, next.watts);
    const normal = start.support, nextNormal = end.support;
    if (next.travel >= RAMP_LENGTH || nextNormal <= 0) {
      const edge = (RAMP_LENGTH - s.travel) / (next.travel - s.travel);
      const unload = nextNormal <= 0 ? normal / (normal - nextNormal) : Infinity;
      s = interpolate(s, next, Math.max(0, Math.min(1, edge, unload)));
      samples.push(groundFrame(s));
      break;
    }
    if (next.t > 20 || next.speed <= 0) throw new RangeError('Powered launch failed to clear the deck.');
    samples.push(groundFrame(next));
    s = next;
    start = end;
  }
  const ground = samples.slice(go);
  const remaining = RAMP_LENGTH - s.travel;
  const timeAtTravel = travel => sampleAt(ground, 'travel', travel).t;
  const handoff = sampleAt(ground, 'travel', pushed);
  return { ...base, trial, launchPower, releaseWing: wingState(s), wake: s.wake, speed: s.speed, duration: s.t, pushed: handoff.travel,
    handoffSpeed: handoff.speed, acceleration,
    releaseTravel: s.travel, releaseHeightOffset: remaining * base.dropStep,
    releaseRightOffset: -remaining * base.rightStep, releaseForwardOffset: -remaining * base.forwardStep,
    windTimeOffset: s.t, handoffTime: handoff.t, timeAtTravel,
    rampSampleAt: time => sampleAt(samples,'t',time),
    driveAt(secondsSinceSpinup) {
      const v = sampleAt(samples,'t',secondsSinceSpinup - SPINUP_SECONDS);
      return driveSnapshot(v);
    } };
}
