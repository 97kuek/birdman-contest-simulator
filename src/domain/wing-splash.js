// Detect entry on the same moving wing stations used by the water solver.
// A dry margin prevents repeated events when a panel skims the surface.
const REARM_HEIGHT = .02;

export function wingSplashTracker(events, station, contact) {
  // The first splash comes from the exact mesh contact, which can be a
  // few centimetres below the spar. Avoid duplicating it at the same tip.
  const initialHit = !contact.propellerContact && Math.abs(station - contact.contactSide) < 1;
  let armed = false, previous = Infinity, lastTime = 0;
  let lastRight, lastForward, lastLevel;
  return (t, mid, ch, sh, aft, side, height, level, surface) => {
    // Far from the water the solver skips wave sampling. Also resolve
    // the last dry point when approaching within one fast step.
    level ??= surface && height < surface.bound + .25 ? surface.at(aft, side) : 0;
    const clearance = height - level;
    if (initialHit && t < .06) return;
    if (clearance > REARM_HEIGHT) armed = true;
    if (!armed) return;
    const right = mid.right + side*ch - aft*sh;
    const forward = mid.forward - aft*ch - side*sh;
    if (clearance <= 0) {
      // Interpolate the crossing between successive substep midpoints. The
      // difference includes wing unloading, folding and the moving surface.
      const dt = t - lastTime, f = previous / (previous - clearance);
      const vRight = (right - lastRight) / dt, vForward = (forward - lastForward) / dt;
      events.push({
        station, time: lastTime + dt*f, sink: (previous - clearance) / dt,
        right: lastRight + (right - lastRight)*f, forward: lastForward + (forward - lastForward)*f,
        level: lastLevel + (level - lastLevel)*f, vRight, vForward,
      });
      armed = false;
    }
    previous = clearance;
    lastTime = t;
    lastRight = right;
    lastForward = forward;
    lastLevel = level;
  };
}
