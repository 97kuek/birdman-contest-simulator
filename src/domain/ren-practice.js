import { renDriveRating, propTurnsPerCrank } from './ren-drive.js';
import { CRUISE_AIRCRAFT } from './powered-cruise.js';
import { trialById, trialNavigation } from './time-trial.js';
import { clamp } from './simulation.js';
import { courseById } from './courses.js';

export const flightRings = courseById().gates;
export const ringRadius = flightRings[0].radius;
export const reserveCapacityJ = 15000;
const fadeSeconds = 22;
// A shorter usable sprint budget for the game. Laboratory runs retain the
// measured-work model. The saving rate never exceeds the load forgone.
export const sprintBudget = 4500;
export const launchWatts = 390;
export const recoveryFraction = .20;
const stopFraction = .01;
const trialFadeSeconds = 1.5;
// Pilot profiles for the game. Keep cruise and the drive model at the
// aircraft design point. The rider sets peak power and recovery rate.
const endurance = Object.freeze({ cruise:CRUISE_AIRCRAFT.ren.power, rest:100, sprint:350, critical:193, forcedRecovery:.60 });
const sprinter = Object.freeze({ cruise:CRUISE_AIRCRAFT.nagoya.power, rest:140, sprint:460, critical:212, forcedRecovery:.42 });
export function trialPace(aircraftId) {
  return aircraftId==='nagoya' ? sprinter : endurance;
}
// Trial-only lean about the fixed seat, positive aft. The threshold is
// above the strongest stroke at the aircraft's cruise power. Tuck into a sprint
// and relax as actual output fades, independent of track and attitude.
export function sprintPostureRate(displacement, watts, cruise = renDriveRating.power) {
  const threshold = Math.max(240, 1.16 * cruise);
  const push = clamp((watts - threshold) / (launchWatts - threshold), 0, 1);
  return (-.09 * push - displacement) / .75;
}

export function trialCgShift(displacement, profile) {
  // Estimate 60% of rider mass moving with the torso. Crank motion is
  // accounted for separately by riderReaction.
  return displacement * .6 * (profile.mass - profile.emptyMass) / profile.mass;
}

export function stamina(reserve) {
  return clamp(reserve/sprintBudget, 0, 1);
}
export function needsRecovery(reserve, locked) {
  return locked ? stamina(reserve)<recoveryFraction : stamina(reserve)<=stopFraction;
}
// Seconds at the nominated sprint, including the final exponential fade
// until forced rest. Same work balance and time constant as availablePower.
export function sprintSeconds(reserve, pace) {
  const drain = pace.sprint - pace.critical;
  const fadeAt = drain * trialFadeSeconds;
  const stop = sprintBudget * stopFraction;
  if (!(reserve > stop)) return 0;
  return Math.max(0, (reserve - fadeAt) / drain)
    + trialFadeSeconds * Math.log(Math.min(reserve, fadeAt) / stop);
}
// Two alternating downstrokes per revolution. These amplitudes and cadence
// response are game parameters, normalised to the rated 72 rpm at cruise.
export function strokeDemand(mean, angle, cadence, cruise = renDriveRating.power) {
  const target = renDriveRating.rpm / propTurnsPerCrank + .075 * (mean - cruise);
  const load = clamp(1 + .24 * (cadence / target - 1), .84, 1.04);
  return mean * load * (1 - .115 * Math.cos(2 * angle));
}

export function recoverSprint(watts, reserve, dt, pace, exhausted = false) {
  const margin = pace.critical - watts;
  // Forced recovery is less efficient than easing off before exhaustion.
  const efficiency = exhausted ? pace.forcedRecovery : .8;
  return clamp(reserve + dt * margin * (margin > 0 ? efficiency : 1), 0, sprintBudget);
}

export { scenarioClimate as riderClimate } from './atmosphere.js';

export function riderCriticalPower(climate, airspeed) {
  const heat = clamp((climate.celsius - 20) / 12, 0, 1);
  const humid = clamp((climate.humidity - .4) / .4, 0, 1);
  const ventilation = Math.min(1, .4 * Math.max(0, airspeed) / 4.44);
  return 210 * (1 - heat * (.025 + .025 * humid + .06 * (1 - ventilation)));
}

export function availablePower(requested, reserve, dt, criticalPower = 210, trial = false) {
  // A rider can spend at most the remaining work over the final fade interval.
  // Integrate the exponential exactly to avoid a cliff at the end of a sprint.
  const excessLimit = reserve * -Math.expm1(-dt / (trial ? trialFadeSeconds : fadeSeconds)) / dt;
  return Math.min(requested, criticalPower + excessLimit);
}

export function updateReserve(watts, reserve, dt, criticalPower) {
  const margin = criticalPower - watts;
  if (margin <= 0) return Math.max(0, reserve + margin * dt);
  const tau = 546 * Math.exp(-.01 * margin) + 316;
  const recovery = (reserveCapacityJ - reserve) * -Math.expm1(-dt / tau) * Math.min(1, margin / 40);
  return reserve + recovery;
}

export function pedalEffort(requested, reserve, dt, criticalPower = 210) {
  const watts = availablePower(requested, reserve, dt, criticalPower);
  return { watts, reserve: updateReserve(watts, reserve, dt, criticalPower) };
}

// Cross the plane in the flight direction. The airframe reference point
// counts, so the 32 m wing can extend through the luminous rim.
export function ringCrossing(index, from, to, courseId) {
  const ring = courseById(courseId).gates[index];
  if (!ring || from.forward >= ring.forward || to.forward < ring.forward) return null;
  const fraction = (ring.forward - from.forward) / (to.forward - from.forward);
  const x = from.right + fraction * (to.right - from.right) - ring.right;
  const y = from.height + fraction * (to.height - from.height) - ring.height;
  const error = Math.hypot(x, y) / ring.radius;
  const side = Math.abs(x) > Math.abs(y) ? (x < 0 ? '左' : '右') : (y < 0 ? '下' : '上');
  return { fraction, miss: error > 1 ? side : null, centered: error <= .5 };
}

// All displays use the horizontal range to the gate centre. Progress is
// measured along the course axis so a lateral correction never rewinds it.
export function correctionArrow(target) {
  if (target?.turn) return target.turn > 0 ? '→' : '←';
  if (target?.climb) return target.climb > 0 ? '↑' : '↓';
  return '';
}

export function navigation(sample) {
  if(trialById(sample.courseId)) return trialNavigation(sample);
  const { courseId, courseLeg, forward, right = 0, track = 0, height }=sample;
  const gates = courseById(courseId).gates;
  const mark = gates[courseLeg];
  if (!mark) return null;
  const start = gates[courseLeg - 1]?.forward ?? 0;
  const next = gates[courseLeg+1];
  // A separate look-ahead cue describes the next leg, not the correction
  // needed to reach this gate. Suppress it when the current gate is at risk.
  const bend = next && Math.atan2(next.right-mark.right,next.forward-mark.forward) - track;
  const dx = mark.right - right, dy = mark.forward - forward;
  const angle = Math.atan2(dx, dy) - track;
  const drift = dx * Math.cos(track) - dy * Math.sin(track);
  const vertical = mark.height - (height ?? mark.height);
  return {
    number: courseLeg + 1,
    upcoming: next && dy < 32 && dy > 0 && Math.abs(drift) < mark.radius*.72 && Math.abs(vertical) < mark.radius*.65
      ? Math.abs(next.height-mark.height) >= 1.5 ? (next.height > mark.height ? 'up' : 'down')
        : Math.abs(bend) > .09 ? (bend > 0 ? 'right' : 'left') : null
      : null,
    metres: Math.hypot(dx, dy),
    correction: Math.atan2(Math.sin(angle), Math.cos(angle)),
    progress: clamp((forward - start) / (mark.forward - start), 0, 1),
    turn: Math.abs(drift) > mark.radius * .72 ? Math.sign(drift) : 0,
    climb: Math.abs(vertical) > mark.radius * .65 ? Math.sign(vertical) : 0,
  };
}
