import { boardingEnd, firstSwing, legInertia, hipLimit, pilotMoments, travelForPilotShift } from './trainer-pilot.js';
import { clamp } from './simulation.js';
import { aircraftProfile } from './aircraft-profiles.js';

const ryukai = aircraftProfile();

// Tatsumi's published empty/gross masses are 48/100 kg. Of the remaining
// 52 kg we model 4 kg of equipment as stationary.
// The effective moving mass and the cabin travel are simulation assumptions.
export const PILOT_SHIFT = Object.freeze({
  emptyMass: ryukai.emptyMass, fixedPayloadMass: 4, releaseCgShift: ryukai.releaseCgShift,
  maxBodyTravel: hipLimit, maxBodyRate: 0.30, cruiseActiveResponseSeconds: 0.20,
});
function movingMassFraction(profile) {
  return (profile.mass - profile.emptyMass - PILOT_SHIFT.fixedPayloadMass) / profile.mass;
}

// Metres along the aircraft, aft positive. Replay samples store the combined CG.
export function cgShiftFromBody(bodyShift, profile = ryukai, boardingTime) {
  if(profile.fixedPilot) return 0;
  if(profile.trainer) return pilotMoments(bodyShift,boardingTime).dx*profile.trainer.pilot/profile.mass;
  return bodyShift*movingMassFraction(profile);
}
export function bodyShiftFromCg(cgShift, profile = ryukai) {
  if(profile.fixedPilot) return 0;
  if(profile.trainer) return travelForPilotShift(cgShift*profile.mass/profile.trainer.pilot);
  return cgShift/movingMassFraction(profile);
}
export const limitBodyShift = metres => clamp(metres, -PILOT_SHIFT.maxBodyTravel, PILOT_SHIFT.maxBodyTravel);

// Longitudinal contribution to pitch and yaw inertia. Subtract the
// translation of the entire system, including the non-moving airframe.
export function pilotInertia(profile, bodyShift, bodyRate = 0, boardingTime) {
  const mass = profile.trainer.pilot;
  const station = profile.pilotStation - profile.cg;
  function change(dt) {
    const time=boardingTime===undefined ? undefined : boardingTime+dt;
    const {dx,dxx}=pilotMoments(bodyShift+bodyRate*dt,time);
    return mass*(dxx+2*station*dx-mass/profile.mass*dx*dx);
  }
  const delta=change(0), dt=1e-5;
  const moving=bodyRate || (boardingTime>=firstSwing && boardingTime<=boardingEnd);
  return {
    pitch: profile.pitchInertia + delta + legInertia(profile,boardingTime),
    yaw: profile.yawInertia + delta,
    rate: moving ? (change(dt)-change(-dt))/(2*dt) : 0,
    verticalRate: boardingTime>=firstSwing && boardingTime<boardingEnd
      ? (legInertia(profile,boardingTime+dt)-legInertia(profile,boardingTime-dt))/(2*dt) : 0,
  };
}

// Inferred input for the 2025 reference flight. Times are seconds from release.
// The target moves through the same travel and rate limits as a player's input.
export const TATSUMI_PULLUP = Object.freeze({
  holdUntil: 0.60, easeAt: 2.45, resumeTrimAt: 4.4, activeResponseSeconds: 0.12, activeBodyRate: 0.42,
});

export function launchBodyTarget(time, input, opening = TATSUMI_PULLUP) {
  const rest = time < opening.holdUntil ? bodyShiftFromCg(ryukai.releaseCgShift) : 0;
  // A full command can reach either stop even while the neutral stance is forward.
  return (1 - Math.abs(input)) * rest + input * PILOT_SHIFT.maxBodyTravel;
}

export const referenceTiming = Object.freeze({ returnSeconds: 0.45, onsetMetres: 0 });
const PILOT = Object.freeze({
  engagementMetres: 40, previousEngagementMetres: 65, earlyReturnMetres: 40,
  landingSpeed: 7.9, cruiseSpeedIncrement: 1.95, approachHeight: 2, flareHeight: 1.6,
  speedGain: 0.03, climbGain: 0.06, pitchDamping: 0.2, flareOffset: 0.07, flareClimbGain: 0.12,
});

function trimBodyTarget({ pathLength, w, q }, speed, clearance, { pilot, onsetMetres }) {
  const cruise = clamp(clearance / PILOT.approachHeight, 0, 1);
  const targetSpeed = PILOT.landingSpeed + PILOT.cruiseSpeedIncrement * cruise;
  const flare = clamp(1 - clearance / PILOT.flareHeight, 0, 1);
  const trimShift = PILOT.speedGain * (speed - targetSpeed) - PILOT.climbGain * w - PILOT.pitchDamping * q;
  const flareShift = flare * (PILOT.flareOffset - PILOT.flareClimbGain * w);
  const length = pilot ? PILOT.engagementMetres : PILOT.previousEngagementMetres;
  const engagement = clamp((pathLength - (pilot ? onsetMetres : 0)) / length, 0, 1);
  // The trim controller requests displacement of the combined CG, in metres.
  return limitBodyShift(bodyShiftFromCg(engagement * (trimShift + flareShift)));
}

export function resolveOpening(overrides) {
  if (!overrides) return TATSUMI_PULLUP;
  const opening = { ...TATSUMI_PULLUP, ...overrides };
  const { holdUntil, easeAt, resumeTrimAt, activeResponseSeconds, activeBodyRate } = opening;
  if (![holdUntil, easeAt, resumeTrimAt, activeResponseSeconds, activeBodyRate].every(Number.isFinite)
      || holdUntil < 0 || easeAt < holdUntil || resumeTrimAt < easeAt || activeResponseSeconds <= 0 || activeBodyRate <= 0) {
    throw new RangeError('Opening control times must be ordered and response time and speed limit must be positive.');
  }
  return opening;
}

// A released control corresponds to the seat centre from the first frame.
// The posture at the deck edge is an initial condition, never a timed command.
export function manualBodyRate(bodyShift, input) {
  const target = limitBodyShift(input * PILOT_SHIFT.maxBodyTravel);
  const tau = referenceTiming.returnSeconds + Math.abs(input) *
    (PILOT_SHIFT.cruiseActiveResponseSeconds - referenceTiming.returnSeconds);
  return clamp((target - bodyShift) / tau, -PILOT_SHIFT.maxBodyRate, PILOT_SHIFT.maxBodyRate);
}

export function weightShiftRate(state, time, speed, pilotInput, clearance, options) {
  const { pilot, referenceControl, contestOpening, opening = TATSUMI_PULLUP, returnSeconds } = options;
  const { bodyShift, pathLength } = state;
  const direct = contestOpening && (!referenceControl || time < opening.resumeTrimAt);
  let desired, responseTime = referenceTiming.returnSeconds, rateLimit = PILOT_SHIFT.maxBodyRate;
  if (direct) {
    const pulling = time >= opening.holdUntil && time < opening.easeAt;
    const command = referenceControl ? Number(pulling) : pilotInput;
    desired = launchBodyTarget(time, command, opening);
    // Deliberate movement settles faster than a release to neutral. Blend for analog inputs.
    const earlyPull = command > 0 && time < opening.easeAt;
    const activeTime = earlyPull ? opening.activeResponseSeconds : PILOT_SHIFT.cruiseActiveResponseSeconds;
    responseTime += Math.abs(command) * (activeTime - responseTime);
    if (earlyPull) rateLimit += Math.abs(command) * (opening.activeBodyRate - rateLimit);
  } else {
    desired = referenceControl ? trimBodyTarget(state, speed, clearance, options)
      : limitBodyShift(PILOT_SHIFT.maxBodyTravel * pilotInput);
    if (pilot && pathLength < PILOT.earlyReturnMetres && bodyShift < 0 && desired > bodyShift) {
      responseTime = returnSeconds;
    }
  }
  return clamp((desired - bodyShift) / responseTime, -rateLimit, rateLimit);
}
