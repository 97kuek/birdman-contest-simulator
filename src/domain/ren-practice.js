import { clamp } from './simulation.js';
// Short lake course in platform right/forward metres. Designed for play.
export const practiceBuoys = Object.freeze([
  { right: -34, forward: 140 }, { right: 20, forward: 272 }, { right: 85, forward: 395 },
]);
const captureRadius = 23;
export const reserveCapacityJ = 15000;

export { scenarioClimate as riderClimate } from './atmosphere.js';

export function riderCriticalPower(climate, airspeed) {
  const heat = clamp((climate.celsius - 20) / 12, 0, 1);
  const humid = clamp((climate.humidity - .4) / .4, 0, 1);
  const ventilation = Math.min(1, .4 * Math.max(0, airspeed) / 4.44);
  return 210 * (1 - heat * (.025 + .025 * humid + .06 * (1 - ventilation)));
}

export function availablePower(requested, reserve, dt, criticalPower = 210) {
  // A rider can spend at most the remaining work over a final 22 s effort.
  // Integrate the exponential exactly to avoid a cliff at the end of a sprint.
  const excessLimit = reserve * -Math.expm1(-dt / 22) / dt;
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

export function nextBuoy(index, position) {
  const mark = practiceBuoys[index];
  return mark && Math.hypot(mark.right - position.right, mark.forward - position.forward) <= captureRadius
    ? index + 1 : index;
}

export function navigation(sample) {
  const index = sample.courseLeg ?? 0, mark = practiceBuoys[index];
  if (!mark) return null;
  const dx = mark.right - sample.right, dy = mark.forward - sample.forward;
  const angle = Math.atan2(dx, dy) - sample.track;
  return { number: index + 1, metres: Math.hypot(dx, dy), correction: Math.atan2(Math.sin(angle), Math.cos(angle)) };
}
