import { geometryAt, hullAtControls } from './water-contact.js';
import { RADIANS_PER_DEGREE } from './units.js';

// A unit projection axis can move this far per component before we rebuild.
// This tunes cost only. Every candidate is projected again at the exact pose.
const radius = .035;
const dot = (p, d) => p[0] * d[0] + p[1] * d[1] + p[2] * d[2];
const nearby = (a, b) => Math.abs(a[0]-b[0]) <= radius &&
  Math.abs(a[1]-b[1]) <= radius && Math.abs(a[2]-b[2]) <= radius;

function support(points, axis) {
  let best = points[0];
  for (const p of points) if (dot(p, axis) > dot(best, axis)) best = p;
  // |deltaAxis · (p-best)| <= radius * ||p-best||₁. A point further
  // behind cannot overtake best anywhere in this neighbourhood.
  return p => dot(best, axis) - dot(p, axis) <= 1e-10 + radius *
    (Math.abs(p[0]-best[0]) + Math.abs(p[1]-best[1]) + Math.abs(p[2]-best[2]));
}

function shortlist(points) {
  if (!points || points.length < 32) return () => points;
  let down, aft, candidates;
  return (d, a) => {
    if (!candidates || !nearby(d, down) || !nearby(a, aft)) {
      down = d;
      aft = a;
      const low = support(points, down), rear = support(points, aft);
      // Keep original order for tied points (e.g. both wheels at once).
      candidates = points.filter(p => low(p) || rear(p));
    }
    return candidates;
  };
}

// Rotate both query directions into hinge coordinates. The hinge translation
// is common to every point on that surface and cancels in the support test.
function deflect([z, y, x], angle, fin) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return fin ? [z*c + x*s, y, x*c - z*s] : [z*c + y*s, y*c - z*s, x];
}

export function createContactQuery(hull) {
  const fixed = shortlist(hull.bodyFixed);
  const fin = shortlist(hull.fin), elevator = shortlist(hull.elevator);
  return (pitch, bank, rudderDeg, elevatorDeg, wing, speed) => {
    if (!wing || !hull.wings || !hull.bodySpatial || !hull.bodyFixed ||
        (!bank && !(rudderDeg && hull.fin) && !(elevatorDeg && hull.elevator))) {
      return geometryAt(pitch, hullAtControls(hull, rudderDeg, elevatorDeg, wing, speed), bank);
    }
    const sp = Math.sin(pitch), cp = Math.cos(pitch), sb = Math.sin(bank), cb = Math.cos(bank);
    const down = [sp, -cb*cp, sb*cp], aft = [cp, cb*sp, -sb*sp];
    const r = rudderDeg * RADIANS_PER_DEGREE, e = elevatorDeg * RADIANS_PER_DEGREE;
    const bodyFixed = fixed(down, aft);
    const tail = r ? fin(deflect(down, r, true), deflect(aft, r, true)) : fin(down, aft);
    const plane = e ? elevator(deflect(down, e, false), deflect(aft, e, false)) : elevator(down, aft);
    const parts = { bodyFixed, fin: tail, elevator: plane, wings: hull.wings,
      hingeZ: hull.hingeZ, elevatorHingeZ: hull.elevatorHingeZ, elevatorHingeUp: hull.elevatorHingeUp };
    return geometryAt(pitch, hullAtControls(parts, rudderDeg, elevatorDeg, wing, speed), bank);
  };
}
