// Keep a small, local position track, independent of the altitude plot.
// Absolute lake coordinates matter when the launch heading changes.
export function flightPath(run, cm) {
  if (!Number.isFinite(run.tailRight) || !Number.isFinite(run.tailForward)) return null;
  const points = [];
  let next = 0;
  for (const s of run.samples) {
    if (s.t < next && s !== run.samples.at(-1)) continue;
    points.push([s.t,s.right,s.height,s.forward,s.heading,s.pitch,s.bank ?? 0].map(n => Math.round(n*1000)/1000));
    next += .25;
  }
  return {cm, points, right:run.tailRight, forward:run.tailForward};
}

export function readFlightPath(input, cm) {
  if (!input || input.length > 42000 || !cm) return null;
  let path;
  try { path = JSON.parse(input); } catch { return null; }
  const valid = n => Number.isFinite(n) && Math.abs(n) < 5000;
  if (path?.cm !== cm || !valid(path.right) || !valid(path.forward)) return null;
  const pts = path.points;
  return Array.isArray(pts) && pts.length >= 2 && pts.length <= 482 &&
    pts.every((p,i) => Array.isArray(p) && p.length === 7 && p.every(valid) &&
      (i ? p[0] >= pts[i-1][0] : p[0] === 0) && p[0] <= 120) ? path : null;
}
