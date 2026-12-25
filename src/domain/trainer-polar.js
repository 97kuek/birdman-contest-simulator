import { RADIANS_PER_DEGREE } from './units.js';

// Effective half-wing angle measured from zero lift. The slope and CLmax
// are whole-wing assumptions. Only the *rise* in profile CD is added to
// the existing cruise drag. See docs/trainer.md for the wind-tunnel proxy.
export function trainerPolar(angle, slope, maximum) {
  const peak = 1.2 * maximum / slope;
  const magnitude = Math.abs(angle);
  const excess = magnitude - peak;
  const demand = magnitude * slope;
  if (demand <= .8 * maximum) return { cl:angle*slope, extraCd:0, excess };
  // Round off the last 20% of lift with a continuous slope down to zero.
  const k = Math.min(1, (demand / maximum - .8) / .4);
  let cl = maximum * (1 - .2 * (1-k)**2);
  let extraCd = .08 * maximum * .2 * k*k;
  if (excess > 0) {
    // Transition to a separated normal force. Beyond the measured range
    // the width of the transition and the flat-plate coefficient are estimates.
    const x = Math.min(1, excess / (12 * RADIANS_PER_DEGREE));
    const mix = x*x*(3-2*x);
    const normal = 1.8 * Math.sin(magnitude);
    cl += mix * (normal * Math.cos(magnitude) - cl);
    extraCd = (1-mix)*(extraCd + 1.2*excess) + mix*normal*Math.sin(magnitude);
  }
  return { cl:Math.sign(angle)*cl, extraCd, excess };
}
