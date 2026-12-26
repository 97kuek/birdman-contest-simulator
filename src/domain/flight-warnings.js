// The belly sensor can still be clear when a wingtip approaches a wave.
// Use the smaller clearance for warnings only. Keep the LCD reading intact.
function waterApproach(s, altitude, stall, prior) {
  const height = Math.min(s.bottomHeight, altitude);
  if (height > 2) return null;
  const sink = -(s.verticalSpeed ?? 0);
  const seconds = sink > .08 ? height / sink : Infinity;
  // Enter at the original thresholds. Widen only the exit boundary so
  // small vertical-speed changes near the surface don't pulse the alarm.
  const urgent = prior === 'imminent';
  const caution = urgent || prior === 'low';
  if (height <= .2 || seconds <= (urgent ? 1.1 : .9)) return 'imminent';
  if (seconds <= (caution ? 2.9 : 2.4) || (stall && height <= 1.5)) return 'low';
  return height <= 1.5 ? 'skim' : null;
}

export function gliderWarnings(s, altitude, prior) {
  const airborne = s.t >= 0 && s.bottomHeight > 1e-8;
  // Suppress the short release transient, including when seeking in a replay.
  const stall = airborne && s.t >= .75 && s.stallExcess > 0;
  const approach = airborne ? waterApproach(s, altitude, stall, prior) : null;
  return { stall, approach, low:approach === 'low' || approach === 'imminent' };
}
