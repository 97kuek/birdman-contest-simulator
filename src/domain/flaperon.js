import { clamp } from './simulation.js';

// Estimated linkage, not measured control travel. Each span coordinate
// is a fraction of the semi-span; chord is measured from the trailing edge.
export const flaperon = Object.freeze({
  inner: .54, outer: .94, chord: .22, rudderLimitDeg: 12.5, up: 8, down: 4,
  flapDeg: 4, extendedSpeed: 6, retractedSpeed: 8,
});

// Positive trailing edge down. Add a common low-speed deflection without
// reducing the pilot's differential travel. Smooth both end stops.
export function flaperonDegrees(rudderDeg = 0, side, speed) {
  const { flapDeg, extendedSpeed, retractedSpeed } = flaperon;
  const t = Number.isFinite(speed) ? clamp((retractedSpeed - speed) / (retractedSpeed - extendedSpeed), 0, 1) : 0;
  const common = flapDeg * t * t * (3 - 2 * t);
  if (!rudderDeg) return common;
  const command = clamp(-side * rudderDeg / flaperon.rudderLimitDeg, -1, 1);
  return common + command * (command < 0 ? flaperon.up : flaperon.down);
}

export function flapCoverage(panel, halfSpan) {
  const start = Math.max(panel.start, halfSpan * flaperon.inner);
  const end = Math.min(panel.end, halfSpan * flaperon.outer);
  return Math.max(0, end - start) / (panel.end - panel.start);
}

// Plain-flap thin-airfoil increments for a trailing-edge hinge. Assume
// 70% effectiveness for the flexible covering and leakage around the gap.
const theta = Math.acos(2 * flaperon.chord - 1);
const effective = .7;
export const flapIncidence = effective * (Math.PI - theta + Math.sin(theta)) / Math.PI;
export const flapMoment = -.5 * effective * Math.sin(theta) * (1 - Math.cos(theta));
