import { RADIANS_PER_DEGREE as rad } from '../domain/units.js';
import { clamp } from '../domain/simulation.js';
import { turnForecast } from '../domain/trial-turn.js';

export function trialGuidance(aircraftId, s, target, course) {
  if (!course || !target) return;
  const profile = turnForecast(aircraftId, s);
  if (!profile) return;
  const { ax, az, wx, wz, air, omega } = profile;
  const turn = -target.side;
  const bank = (s.bank ?? 0) / rad;
  const rate = (s.rollRate ?? 0) / rad;
  const stick = s.rudderDeg ?? 0;
  const rolling = turn * rate > .4 * profile.roll || turn * stick > 4;
  const easing = turn * rate < -.4 * profile.roll || turn * stick < -4;
  const vx = ax + wx, vz = az + wz;
  // Account for reaction time and roll momentum. During opposite input the
  // bank decreases roughly linearly, contributing half its initial turn rate.
  const reaction = bank * stick < 0 || bank * rate < -Math.abs(bank) * profile.roll * .4 ? 0 : .55;
  const tilt = clamp(bank + .2 * rate + reaction * stick / 12.5 * profile.roll, -25, 25);
  const unwind = Math.abs(tilt) / profile.roll;
  const duration = reaction + unwind;
  const angle = omega * Math.tan(tilt * rad) * (reaction + .5 * unwind);
  const dx = ax * Math.cos(angle) + az * Math.sin(angle) + wx;
  const dz = az * Math.cos(angle) - ax * Math.sin(angle) + wz;
  const x = s.right + (vx + dx) * duration / 2;
  const z = s.forward + (vz + dz) * duration / 2;
  if (s.courseLeg === 1 && !target.rounding) {
    // Predict the arrival lane after the pilot has levelled the aircraft.
    // On the long course, even a small bank can carry it past the boundary.
    const seconds = vz > .1 ? target.metres / vz : Infinity;
    const ready = seconds > 0 && seconds < Math.min(3, .45 + (4 - turn * bank) / profile.roll) &&
      turn * (s.right + vx * seconds) < -18 && !rolling && !easing;
    const lane = target.side * course.approachOffset;
    const error = Math.atan2(lane - x, Math.max(60, course.buoy - z)) - Math.atan2(dx, dz);
    const correction = Math.atan2(Math.sin(error), Math.cos(error));
    const steer = Math.abs(correction) > .17 ? Math.sign(correction) : 0;
    const level = bank * correction <= 0;
    return { ready, finalApproach: seconds < 3.5, steer, level };
  }
  // The start and return gates face opposite ways. Resolve both predictions
  // in the pilot's frame so a rightward miss always calls for left input.
  const sense = s.courseLeg === 0 ? 1 : -1;
  const beyond = sense * (z - s.forward) > 0 && sense * (z - course.line) >= 0;
  const gateSeconds = beyond ? duration * (s.forward - course.line) / (s.forward - z)
    : sense * dz > .1 ? duration + (course.line - z) / dz : Infinity;
  const gate = beyond ? s.right + (x - s.right) * gateSeconds / duration
    : Number.isFinite(gateSeconds) ? x + (gateSeconds - duration) * dx : null;
  const through = gate != null && Math.abs(gate) < course.halfWidth - 12;
  if (!target.rounding) {
    const steer = gate == null ? target.turn : through ? 0 : -sense * Math.sign(gate);
    return { gate, gateSeconds, through, steer, level: through || steer * bank < 0 };
  }
  const returning = target.degrees > 90 && turn * s.right > 8;

  // Estimate the lateral extent of the remaining arc at the present tilt.
  // A gentle bank can carry the faster ship well outside the return lane.
  const spin = omega * Math.tan(Math.max(2, turn * tilt) * rad);
  const heading = Math.atan2(turn * ax, az);
  const remaining = heading < -Math.PI / 2 ? 0 : Math.PI - heading;
  const extent = turn * s.right + (air + az + turn * wx * remaining) / spin;
  const wide = extent > course.halfWidth + 12;
  // Heading back early can cross the pole plane on the entry side, even
  // when the full circle would be large enough. Check the actual exit.
  const approaching = vz < -.1 && target.degrees >= 90;
  const wrongSide = approaching && turn * (s.right + vx * (course.buoy - s.forward) / vz) < 4;
  const level = returning && !wrongSide && gate != null && turn * gate <= 65 && turn * bank >= 0;
  const tight = turn * s.right < 0 && (extent < 12 || wrongSide);
  const stable = extent < course.halfWidth - 8 && !tight && !wrongSide && !rolling && !easing && turn * bank >= 4 &&
    turn * bank <= 12 && s.bottomHeight > 1.5 && !target.widen && !target.recover;
  return { gate, gateSeconds, through, level, wide, tight, wrongSide, stable, easing, rolling };
}
