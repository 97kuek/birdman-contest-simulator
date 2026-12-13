// A design-point free-flight experiment. Use cycle-mean shaft inertia to
// isolate the gust from the periodic reaction of the rider's legs.
import { aircraftProfile } from './aircraft-profiles.js';
import { poweredFlightDynamics } from './powered-flight.js';
import { createWake } from './ren-aerodynamics.js';
import { freeTorsion } from './ren-free-torsion.js';
import { torsionResponse } from './ren-torsion.js';
import { RAD_PER_RPM } from './units.js';

const profile = aircraftProfile('ren'), plane = profile.propulsion;
const axes = ['forward', 'right', 'pathLength', 'height', 'heading', 'pitch', 'bank', 'u', 'v', 'w',
  'p', 'q', 'r', 'leftTip', 'rightTip', 'leftTipRate', 'rightTipRate', 'omega', 'propellerAngle'];
const arrayFields = ['wake', 'twist', 'twistRate'];

function advance(out, initial, dt, a, b, c, d) {
  for (const key of axes) out[key] = initial[key] + dt * (d ? a[key] + 2*(b[key] + c[key]) + d[key] : a[key]);
  for (const key of arrayFields) {
    if (!initial[key]) continue;
    const from = initial[key], to = out[key], k = a[key];
    for (let i = 0; i < from.length; i++)
      to[i] = from[i] + dt * (d ? k[i] + 2*(b[key][i] + c[key][i]) + d[key][i] : k[i]);
  }
}

export function freeGustTrial(torsion, { hz = 240, duration = 5, left = .02, right = 0, omitGustResponse = false } = {}) {
  if (!Number.isInteger(hz) || hz < 120 || !(duration > 0) || ![duration, left, right].every(Number.isFinite))
    throw new RangeError('Invalid free gust trial');
  if (torsion && torsionResponse({ ...torsion, speed: plane.speed }).ratio >= 1)
    return { samples: [], truncated: 'divergence' };
  const wind = (_, point, t) => {
    const peak = point.right < -3 ? left : point.right > 3 ? right : 0;
    return { headwind: 0, crosswind: 0, updraft: t < 1 ? peak * Math.sin(Math.PI * t) ** 2 : 0 };
  };
  // The interpolated polars have corners at whole degrees. Refine only
  // steps which cross one, including crossings in the motion-only polar.
  const cells = [];
  let firstStage, crossing;
  function observeSections(stations) {
    for (let i = 0; i < stations.length; i++) {
      const { cell, motionCell, gust } = stations[i];
      const motion = gust ? motionCell.index : cell.index;
      if (firstStage) {
        cells[2*i] = cell.index;
        cells[2*i+1] = motion;
      } else if (cells[2*i] !== cell.index || cells[2*i+1] !== motion) {
        crossing = true;
        break;
      }
    }
  }
  const model = poweredFlightDynamics(profile, { edgeRight: 0, edgeForward: 0 }, 'calm', 0, wind,
    { omitGroundEffect: true, omitGustResponse, observeSections, createTorsion: torsion && freeTorsion(torsion) });
  // Measure height relative to the initial flight path, outside ground effect.
  const initial = () => ({ ...Object.fromEntries(axes.map(k => [k, 0])), u: plane.speed,
    omega: plane.rpm * RAD_PER_RPM, wake: createWake(),
    ...(torsion && { twist: [0,0,0,0], twistRate: [0,0,0,0] }) });
  const x = initial(), mid = initial(), dt = 1 / hz, samples = [];
  const rate = (s, t) => {
    const r = model.rates(s, t, 0, 0);
    if (torsion) r.twist = s.twistRate.slice();
    return r;
  };
  function step(t, h) {
    firstStage = true;
    crossing = false;
    const a = rate(x, t);
    firstStage = false;
    advance(mid, x, h/2, a);
    const b = rate(mid, t + h/2);
    advance(mid, x, h/2, b);
    const c = rate(mid, t + h/2);
    advance(mid, x, h, c);
    const d = rate(mid, t + h);
    if (crossing && h > dt / 4) {
      step(t, h/2);
      step(t + h/2, h/2);
    } else advance(x, x, h/6, a, b, c, d);
  }
  for (let i = 0; i <= duration * hz; i++) {
    const t = i / hz;
    const [l1,l2,r1,r2] = x.twist ?? [0,0,0,0];
    if (!Number.isFinite(l1 + l2 + r1 + r2 + x.bank + x.leftTip + x.rightTip)
        || Math.max(Math.abs(l1) + Math.abs(l2), Math.abs(r1) + Math.abs(r2)) > .05
        || Math.max(Math.abs(x.leftTip), Math.abs(x.rightTip)) > .5)
      return { samples, truncated: 'range' };
    samples.push({ t, height: x.height, bank: x.bank, pitch: x.pitch, right: x.right, speed: Math.hypot(x.u, x.v, x.w),
      heading: x.heading, propellerAngle: x.propellerAngle, leftSecond: l2, rightSecond: r2,
      leftBend: x.leftTip, rightBend: x.rightTip, leftTwist: l1-l2, rightTwist: r1-r2 });
    if (i === duration * hz) break;
    step(t, dt);
  }
  return { samples };
}
