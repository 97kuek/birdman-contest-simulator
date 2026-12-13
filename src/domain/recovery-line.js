import { GRAVITY } from './units.js';
import { renBend } from './ren-wing.js';
import { wingGripSpan } from './runway-support.js';

// Estimated retrieval cord, distinct from the starter's detachable line.
// The Blender sheath is deliberately thicker for visibility.
export const lineReach = 2.3;
export const lineLength = lineReach + .25;
export const weightPerMetre = .018 * GRAVITY;
export const dragAreaPerMetre = .5 * 1.1 * .005;
export const gripBend = renBend(wingGripSpan);

export function lineWindHeight(height) {
  return Math.max(0, height - Math.min(height, lineLength) / 2);
}

// Relative wind at a moving attachment. Heading axes, forward/right/down.
// x = 0 on the spar. Include angular motion and local bending velocity.
export function attachmentWind(axes, air, y, z, tipRate, u, v, w, p, q, r) {
  const { sh, ch, sb, cb, sp, cp } = axes;
  const axial = q * z - r * y, side = -p * z, normal = p * y - gripBend * tipRate;
  const down = side * sb + normal * cb;
  const cross = air.crosswind ?? 0;
  return {
    forward: -air.headwind * ch - cross * sh - u - axial * cp - down * sp,
    right: air.headwind * sh - cross * ch - v - side * cb + normal * sb,
    down: w - air.updraft + axial * sp - down * cp,
  };
}

// Quasi-static free line. Resolve drag normal to the line, neglect skin
// friction. At equilibrium k (H cos a - D sin a)^2 = weight sin a.
// The horizontal-flow solution seeds a bounded Newton iteration.
export function freeLine(wind, density, height) {
  const h = Math.sqrt(wind.forward ** 2 + wind.right ** 2);
  const k = density * dragAreaPerMetre / weightPerMetre;
  const ratio = k * h * h;
  let sin = 2 * ratio / (1 + Math.sqrt(1 + 4 * ratio * ratio));
  let cos = Math.sqrt(1 - sin * sin);
  const d = wind.down;
  if (d < 0 && k * d * d >= 1) {
    // No hanging, positive-tension equilibrium in this upflow.
    return { forward: h ? wind.forward / h : 0, right: h ? wind.right / h : 0,
      down: h ? 0 : -1, tension: 0 };
  } else if (h && d && k) {
    // t = tan(a/2) converts the equilibrium into a polynomial on [0,1].
    // Stop the bracket at zero normal flow when the wind blows down.
    let low = 0, high = d > 0 ? h / (d + Math.sqrt(h * h + d * d)) : 1;
    let t = Math.min(high, sin / (1 + cos));
    // Near slack, a shallow derivative can stall Newton. Finish by
    // bisection (48 halvings bound the remaining interval below 4e-15).
    const newtonSteps = 12;
    for (let i = 0; i < newtonSteps + 48; i++) {
      const normal = h * (1 - t * t) - 2 * d * t;
      const error = k * normal * normal - 2 * t * (1 + t * t);
      if (Math.abs(error) < 1e-12) break;
      if (error > 0) low = t;
      else high = t;
      if (i >= newtonSteps) {
        t = (low + high) / 2;
        continue;
      }
      const slope = 2 + 6 * t * t + 4 * k * normal * (h * t + d);
      const next = t + error / slope;
      t = next > low && next < high ? next : (low + high) / 2;
    }
    sin = 2 * t / (1 + t * t);
    cos = (1 - t * t) / (1 + t * t);
  }
  // The runway carries the weight of any excess lying on it.
  const tension = weightPerMetre * Math.min(lineLength * cos, Math.max(0, height));
  return { forward: h ? wind.forward / h * sin : 0, right: h ? wind.right / h * sin : 0,
    down: cos, tension };
}

// Once caught, the runner pulls down on the nearly vertical segment.
// Its transverse load is shared by both ends. The wing carries its weight
// plus the separate hand force solved by the ground-contact model.
export function lineLoad(wind, density, height, runner) {
  if (runner?.holding && !runner.target.direct) {
    const hand = runner.target.handY;
    const length = Math.min(lineReach, Math.max(0, height - hand));
    const scale = .5 * length * density * dragAreaPerMetre * Math.hypot(wind.forward, wind.right);
    return { forward: scale * wind.forward, right: scale * wind.right, down: length * weightPerMetre };
  }
  const line = freeLine(wind, density, height);
  return { forward: line.forward * line.tension, right: line.right * line.tension, down: line.down * line.tension };
}
