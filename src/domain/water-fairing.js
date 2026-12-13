import { GRAVITY } from './units.js';
import { WATER_DENSITY, speedAt, submergedFraction, waterPoint } from './water-impulse.js';

// The shell is not a sealed boat. Retain the previous effective volume and
// residual displacement pending actual foam, vent and immersion data.
const capacity = .180, residual = .036, discharge = .62;
const pressureCoefficient = .85;
const specificWeight = WATER_DENSITY * GRAVITY;

// Unit circle cut at y = level. The fraction and its first moment also
// describe an ellipse after scaling it to a circle and rotating the cut.
export function segmentArea(level) {
  if (level <= -1) return 0;
  if (level >= 1) return 1;
  return (Math.acos(-level) + level * Math.sqrt(1 - level * level)) / Math.PI;
}

function centroid(level, fraction) {
  if (!fraction || fraction === 1) return 0;
  return -2 * Math.max(0, 1 - level * level) ** 1.5 / (3 * Math.PI * fraction);
}

// Invert the area function once, at equal intervals of waterline height.
const divisions = 256;
const levels = Float64Array.from({ length: divisions + 1 }, (_, i) => segmentArea(2*i/divisions - 1));
function waterline(fraction) {
  let lo = 0, hi = divisions;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (levels[mid] < fraction) lo = mid;
    else hi = mid;
  }
  return 2 * (lo + (fraction - levels[lo]) / (levels[hi] - levels[lo])) / divisions - 1;
}

function skin(section, a, b, sectors) {
  const { width, radius } = section;
  const dz = b.aft - a.aft, arc = 2 * Math.PI / sectors;
  return Array.from({ length: sectors }, (_, i) => {
    const c = Math.cos((i + .5)*arc), s = Math.sin((i + .5)*arc);
    const dx = (b.width - a.width)*c, dy = b.up - a.up + (b.radius - a.radius)*s;
    const tx = -width*s, ty = radius*c;
    // Outward normal times area from the two surface tangents.
    const nx = ty*dz, ny = -tx*dz, nz = tx*dy - ty*dx;
    const norm = Math.hypot(nx, ny, nz);
    return { x: width*c, y: radius*s, nx: nx/norm, ny: ny/norm, nz: nz/norm,
      dx, dy, dz, tx: tx*arc, ty: ty*arc, area: norm*arc/2 };
  });
}

function loft(frames, sectors) {
  const sections = [];
  // Two Gauss points integrate the linearly lofted section area and its
  // first moments exactly when the whole interval is immersed.
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i-1], b = frames[i];
    for (const f of [.5 - Math.sqrt(1/12), .5 + Math.sqrt(1/12)]) {
      const lerp = key => a[key] + f * (b[key] - a[key]);
      const width = lerp('width'), radius = lerp('radius');
      const volume = Math.PI * width * radius * (b.aft - a.aft) / 2;
      const section = { aft: lerp('aft'), up: lerp('up'), width, radius, volume, fill: 0, line: -1 };
      section.skin = skin(section, a, b, sectors);
      sections.push(section);
    }
  }
  return sections;
}

// Two equivalent ellipsoids fitted to the seated rig. Split volume by
// the same leg mass fractions as analysis/ren-crank-inertia.js.
const legShare = 2 * (.1416 + .0433 + .0137);
const rider = [
  { share: legShare, width: .20, radius: .19, length: .48, up: -.31, aft: -.48 },
  { share: 1 - legShare, width: .19, radius: .40, length: .15, up: .06, aft: .10 },
];

export function waterFairing(frames, opening, {
  pressureScale = 1, openingScale = 1, sectors = 16, pilotVolume = 0,
} = {}) {
  if (![opening, pressureScale, openingScale, pilotVolume].every(x => Number.isFinite(x) && x >= 0) ||
      pilotVolume >= capacity - residual || !Number.isInteger(sectors) || sectors < 3) {
    throw new RangeError('Invalid water fairing parameters');
  }
  // The pilot occupies part of the original volume, not extra buoyancy.
  const volume = capacity - pilotVolume, permeable = 1 - residual / volume;
  const sections = loft(frames, sectors);
  const envelope = sections.reduce((sum, section) => sum + section.volume, 0);
  const flow = { level: 0, forward: 0, right: 0, up: 0 };
  const pressure = .5 * WATER_DENSITY * pressureCoefficient * pressureScale;
  const flowRate = discharge * opening * openingScale / (permeable * volume);

  function apply(system, rates, pose, surface, cb, sb, cp, sp, dt) {
    let displaced = 0, flooded = 0, mx = 0, my = 0, mz = 0;
    for (const section of sections) {
      const { width, radius, up, aft } = section;
      const v = section.volume * volume / envelope;
      const vx = -sb*cp*width, vy = cb*cp*radius;
      const range = Math.sqrt(vx*vx + vy*vy);
      const center = up*cb*cp - aft*sp + pose.height;
      if (!section.fill && center - range > (surface?.bound ?? 0)) continue;
      surface?.at(aft*cp + up*cb*sp, up*sb, center, flow);
      const depth = flow.level - center;
      const level = depth / Math.max(1e-12, range);
      const fraction = segmentArea(level);
      if (!fraction && !section.fill) continue;

      // Vented effective bays with low openings. The head reverses on
      // emergence. Never cross the equilibrium free surface in one step.
      const previous = section.fill;
      if (flowRate && section.fill !== fraction) {
        const head = Math.max(-range, depth) - range * section.line;
        const change = dt * flowRate * Math.sqrt(2 * GRAVITY * Math.abs(head));
        const gap = fraction - section.fill;
        section.fill += Math.sign(gap) * Math.min(Math.abs(gap), change);
        section.line = waterline(section.fill);
      }
      const water = permeable * v * section.fill;
      const buoyant = v*fraction - water;
      const inner = centroid(section.line, section.fill) / Math.max(1e-12, range);
      const arm = v*fraction*centroid(level, fraction) / Math.max(1e-12, range) - water*inner;
      if (water) {
        // Retained liquid moves with its bay. Incoming water brings lake
        // momentum, while drainage leaves at the local velocity of the bay.
        const point = waterPoint(width*vx*inner, up + radius*vy*inner, aft, cb, sb, cp, sp);
        const mass = WATER_DENSITY * water;
        const incoming = WATER_DENSITY * permeable * v * Math.max(0, section.fill - previous);
        for (let i = 0; i < 3; i++) {
          const axis = i === 0 ? point.forward : i === 1 ? point.right : point.vertical;
          const current = i === 0 ? flow.forward : i === 1 ? flow.right : flow.up;
          const momentum = (mass - incoming) * speedAt(axis, rates) + incoming * current;
          system.apply(axis, mass / dt, momentum / dt);
        }
      }
      displaced += v*fraction;
      flooded += water;
      mx += width*vx*arm;
      my += up*buoyant + radius*vy*arm;
      mz += aft*buoyant;
      if (!fraction || !pressure) continue;

      // Integrate the incoming normal momentum on each wetted face.
      for (const p of section.skin) {
        const h = p.y*cb - p.x*sb;
        const wet = submergedFraction(depth - h*cp,
          Math.abs((p.dy*cb - p.dx*sb)*cp - p.dz*sp)/2,
          Math.abs((p.ty*cb - p.tx*sb)*cp));
        if (!wet) continue;
        const nu = p.ny*cb - p.nx*sb, ns = p.nx*cb + p.ny*sb;
        const nf = nu*sp - p.nz*cp, nv = nu*cp + p.nz*sp;
        const high = up*cb + h, side = p.x*cb + (up+p.y)*sb;
        const roll = ns*high - nu*side, pitch = p.nz*high - nu*aft;
        const yaw = -nf*side - ns*(aft*cp + high*sp);
        const current = nf*flow.forward + ns*flow.right + nv*flow.up;
        const approach = nf*rates[0] + ns*rates[1] + nv*rates[2] +
          roll*rates[3] + pitch*rates[4] + yaw*rates[5] - current;
        if (approach <= 0) continue;
        const k = pressure * p.area * wet * approach;
        system.face(nf, ns, nv, roll, pitch, yaw, k, k*current);
      }
    }
    // An immersed pilot excludes water even if the fairing floods. Integrate
    // a spherical cap in scaled coordinates and transform its centroid back.
    if (pilotVolume) for (const { share, width, radius, length, up, aft } of rider) {
      const x = -sb*cp*width, y = cb*cp*radius, z = -sp*length;
      const range = Math.sqrt(x*x + y*y + z*z);
      const center = up*cb*cp - aft*sp + pose.height;
      if (center - range >= (surface?.bound ?? 0)) continue;
      const level = surface?.at(aft*cp + up*cb*sp, up*sb) ?? 0;
      const cut = Math.min(1, (level - center) / range);
      if (cut <= -1) continue;
      const submerged = share*pilotVolume * (2 + 3*cut - cut**3) / 4;
      const moment = -share*pilotVolume * 3/16 * (1 - cut*cut)**2 / range;
      displaced += submerged;
      mx += width*x*moment;
      my += up*submerged + radius*y*moment;
      mz += aft*submerged + length*z*moment;
    }

    // Apply the integrated force and moments directly. The centre of
    // action is undefined when trapped water exactly balances displacement.
    const vertical = waterPoint(mx, my, mz, cb, sb, cp, sp).vertical;
    system.rhs[2] += dt*specificWeight*(displaced - flooded);
    system.rhs[3] += dt*specificWeight*vertical[3];
    system.rhs[4] += dt*specificWeight*vertical[4];
    return { displaced, flooded };
  }
  return { apply, envelope };
}
