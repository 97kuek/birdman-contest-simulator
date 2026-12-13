import { isOnPavement, runwayHalfWidth, runwayLength } from './runway-support.js';
import {
  ROLLING_COEFFICIENT, advanceWheel, axleImpulse, camberSlip, lateralImpulse, spinupSideImpulse,
  nominalCorneringStiffness, wheelImpulse, tyreContact, tyreFriction, tyreRadius, tubeRadius,
} from './ren-wheels.js';
import { renBend } from './ren-wing.js';
import { CG_HEIGHT } from './aircraft-dynamics.js';
import { includeVertex, projectHalfWing } from './wing-contact.js';

// Each row is the vertical velocity of a contact point. The two wheels can
// separate independently, and the lowest vertex can change as a wing flexes.
function velocity(row, v) {
  return pointSpeed(row, v, v.w);
}

function applyImpulse(v, response, impulse) {
  v.w += response.w * impulse;
  v.u += response.u * impulse;
  v.v += response.v * impulse;
  v.p += response.p * impulse;
  v.q += response.q * impulse;
  v.r += response.r * impulse;
  v.leftTipRate += response.leftTipRate * impulse;
  v.rightTipRate += response.rightTipRate * impulse;
}

// Differentiate the vertical projection of a wing or gear point.
function contactRow(row, { cp, sp, cb, sb }, aft, side, left, right) {
  row.p = -side * cp;
  row.q = -aft * cb - side * sp * sb;
  row.r = aft * sb - side * sp * cb;
  row.left = left;
  row.right = right;
  return row;
}

function response(profile, inertia, { cp, sp, cb, sb }, row, vertical = 1, forward = 0, side = 0) {
  const normal = (vertical * cp - forward * sp) * cb + side * sb;
  const hit = inertia.impulseResponse(normal, row.q, row.p, row.left, row.right);
  // Only the body-normal part couples to the displaced air and spar.
  const correction = hit.normal - normal / profile.mass;
  return { w: vertical / profile.mass + cp * cb * correction,
    u: forward / profile.mass - sp * cb * correction, v: side / profile.mass + sb * correction, p: hit.roll, q: hit.pitch,
    r: row.r / profile.yawInertia, leftTipRate: hit.left, rightTipRate: hit.right };
}

// Add both hand loads before applying the inverse mass matrix, preserving
// symmetry when the two runners take up the same tension.
export function applyWingSupport(v, profile, inertia, axes, left, right, dt) {
  const a = left.verticalN * dt, b = right.verticalN * dt;
  if (!a && !b) return;
  const up = axes.cp * axes.cb;
  const l = left.target, r = right.target;
  const row = contactRow({}, axes, l.point.z * a + r.point.z * b, l.point.x * a + r.point.x * b,
    up * renBend(Math.abs(l.station)) * a, up * renBend(Math.abs(r.station)) * b);
  applyImpulse(v, response(profile, inertia, axes, row, a + b), 1);
}

// For longitudinal friction the wheel takes the torque about its own
// axle. The airframe sees drag at the hub, not the full CG-to-road arm.
// Horizontal contact direction resolved onto the three body rates.
// Coordinates are right, up and aft from the CG in heading axes.
function tangent(row, { cp, sp, cb, sb }, x, y, z, along, across) {
  const yaw = across * (y * sp - z * cp) - along * x * cp;
  row.p = along * x * sp + across * (z * sp + y * cp);
  row.q = yaw * sb - along * y * cb;
  row.r = yaw * cb + along * y * sb;
  row.left = row.right = 0;
  row.along = along;
  row.across = across;
  row.impulse = 0;
  row.response = null;
  return row;
}

function tangentSpeed(row, v) {
  return pointSpeed(row, v, row.along * v.u + row.across * v.v);
}

function pointSpeed(row, v, translation) {
  return translation + row.p * v.p + row.q * v.q + row.r * v.r
    + row.left * v.leftTipRate + row.right * v.rightTipRate;
}

export const restSpeed = .005; // m/s, numerical rest tolerance
const brakeForcePerRunnerN = 55;
const gripBuildSeconds = .7;
const gripFollowSpeed = .2; // m/s, assumed speed at which arms can follow the grip

// Wing friction and catcher forces oppose the motion of a point on
// the aircraft. Constrain the vector magnitude, not each axis separately.
// The skin/turf coefficient has not been measured. Keep the same
// prior on both surfaces until an independent test distinguishes them.
export const wingFriction = .42;
const sharedSlipSpeed = .001; // m/s for two loaded vertices on one panel

function planarConstraint(profile, inertia, axes, x, y, z, left = 0, right = 0) {
  const along = tangent({}, axes, x, y, z, 1, 0);
  const across = tangent({}, axes, x, y, z, 0, 1);
  // The bending mode moves along body-up, even in a banked turn.
  along.left = -axes.sp * axes.cb * left;
  along.right = -axes.sp * axes.cb * right;
  across.left = axes.sb * left;
  across.right = axes.sb * right;
  const a = response(profile, inertia, axes, along, 0, 1);
  const b = response(profile, inertia, axes, across, 0, 0, 1);
  const xx = pointSpeed(along, a, a.u), yy = pointSpeed(across, b, b.v);
  const xy = pointSpeed(across, a, a.v);
  // Largest eigenvalue of J M⁻¹ Jᵀ bounds the speed change per impulse.
  const inverseMass = .5 * (xx + yy + Math.hypot(xx - yy, 2 * xy));
  return { along, across, a, b, xx, xy, yy, inverseMass, forward: 0, side: 0 };
}

// Minimise the contact's kinetic energy inside the friction disk.
// With W = J M^-1 J^T, solve (W + lambda I) p = -slip_free.
// lambda = 0 allows sticking. For runners and shared contacts the
// minimum lambda models limited slip. If that solution exceeds the
// disk, solve for its rim by Newton iteration on 1/|p|.
function projectPlanar(g, v, limit, followSpeed) {
  const { along, across, a, b, xx, xy, yy, inverseMass } = g;
  const u = xx * g.forward + xy * g.side - pointSpeed(along, v, v.u);
  const w = xy * g.forward + yy * g.side - pointSpeed(across, v, v.v);
  let x = 0, y = 0;
  if (limit > 0) {
    let lambda = Math.max(followSpeed / limit, Math.hypot(u, w) / limit - inverseMass);
    for (let i = 0; i < 8; i++) {
      const h = xx + lambda, k = yy + lambda, det = h * k - xy * xy;
      x = (k * u - xy * w) / det;
      y = (h * w - xy * u) / det;
      const norm = Math.hypot(x, y);
      if (norm <= limit) break;
      if (norm - limit < 1e-11 || i === 7) {
        x *= limit / norm;
        y *= limit / norm;
        break;
      }
      lambda += (norm / limit - 1) * norm ** 2 * det / (k * x * x - 2 * xy * x * y + h * y * y);
    }
  }
  const dx = x - g.forward, dy = y - g.side;
  g.forward = x;
  g.side = y;
  applyImpulse(v, a, dx);
  applyImpulse(v, b, dy);
  return Math.hypot(dx, dy) * inverseMass;
}

// Firm turf estimate within the NACA TR 583 range, not a site measurement.
const turfRolling = .05;

// Fraction of a uniformly loaded ellipse on the inside of a straight edge.
function insideEdge(distance, radius) {
  if (distance >= radius) return 1;
  if (distance <= -radius) return 0;
  const x = distance / radius;
  return .5 + (Math.asin(x) + x * Math.sqrt(1 - x * x)) / Math.PI;
}

function locateContact(centre, row, sin, cos) {
  row.runwayRight = centre.right + row.contactSide * cos - row.contactAft * sin;
  row.runwayForward = centre.forward - row.contactSide * sin - row.contactAft * cos;
}

function pavementFraction(row, rollX, rollZ, compression) {
  const { runwayRight: x, runwayForward: z } = row;
  const edge = runwayHalfWidth - Math.abs(x), end = Math.min(z, runwayLength - z);
  if (Math.min(edge, end) >= tyreRadius) return 1;
  if (Math.min(edge, end) <= -tyreRadius) return 0;
  // Semi-axes from the circular tread and tube sections, projected onto
  // the runway. Only at the four corners are the two cuts approximated.
  const d = Math.min(tubeRadius, Math.max(0, compression));
  const length2 = d * (2 * tyreRadius - d), width2 = d * (2 * tubeRadius - d);
  const rx = Math.sqrt(length2 * rollX ** 2 + width2 * rollZ ** 2);
  const rz = Math.sqrt(length2 * rollZ ** 2 + width2 * rollX ** 2);
  return insideEdge(edge, rx) * insideEdge(end, rz);
}

export function runwayContacts(profile, hull, inertia, contact, {
  rolling = ROLLING_COEFFICIENT, gear, stiffness = nominalCorneringStiffness,
  omitTipYaw = false, omitCamber = false, location, grassRolling = turfRolling,
  grassWingFriction = wingFriction, tipSlipSpeed = 0, observeTip,
} = {}) {
  if (!(Number.isFinite(grassWingFriction) && grassWingFriction >= 0 && Number.isFinite(tipSlipSpeed) && tipSlipSpeed >= 0))
    throw new RangeError('Invalid wing friction parameters');
  const depth = CG_HEIGHT + profile.deckClearance;
  const [nose, main] = profile.wheelStations;
  const rows = Array.from({ length: 6 }, () => ({ impulse: 0, gap: Infinity }));
  const [front, rear] = rows;
  const wheels = [front, rear];
  for (const [i, name] of ['front', 'rear'].entries()) {
    const wheel = wheels[i];
    wheel.speed = contact[name + 'RimSpeed'] ?? 0;
    wheel.angle = contact[name + 'WheelAngle'] ?? 0;
    wheel.axle = {};
    wheel.lateral = {};
  }
  const count = hull.wings ? 4 : 2;
  const predicted = { pitch: 0, bank: 0 };
  function wingPoint(row, half, tip, twist, state, limit) {
    row.friction = null;
    row.aft = Infinity;
    row.bottom = limit;
    row.vertex = projectHalfWing(half, tip, twist ?? 0, 0, state.pitch, state.bank, row);
    row.bend = row.vertex?.[3] ?? 0;
    return row.bend;
  }

  function prepare(row, axes) {
    if (row.response) return;
    row.response = response(profile, inertia, axes, row, 0, row.along, row.across);
    row.inverseMass = tangentSpeed(row, row.response);
  }

  return function resolve(state, axes, v, dt, runners, held = false) {
    const grips = [];
    if (dt && runners) for (const { runner, gripTime } of runners) {
      if (!gripTime) continue;
      const { x, y, z } = runner.centre;
      const limit = brakeForcePerRunnerN * Math.min(1, gripTime / gripBuildSeconds);
      const grip = planarConstraint(profile, inertia, axes, x, y - state.height, z);
      grip.limit = limit * dt;
      grips.push(grip);
    }
    const { cp, sp, cb, sb } = axes;
    const up = cp * cb;
    const sinCamber = gear && !omitCamber ? cp * sb : 0;
    // The wing mesh is span-sorted. Cull branches above both the lower
    // wheel and the runway plus one step of heave, rotation and bending.
    // The full span bounds the radius of any vertex of this aircraft.
    const reach = Math.abs(v.w) + profile.span * Math.hypot(v.p, v.q, v.r)
      + Math.max(Math.abs(v.leftTipRate), Math.abs(v.rightTipRate));
    const tyre = tyreContact(depth, cp, sp, cb, sb);
    // Guided straight runs stay on the centreline. At a skip the flight
    // origin differs from the runway origin, so use the same map as flight.
    const centre = location?.(state);
    const sin = axes.sh ?? Math.sin(centre?.heading ?? 0), cos = axes.ch ?? Math.cos(centre?.heading ?? 0);
    // The wheel axis projected onto the pavement defines the lateral
    // direction. Rolling is perpendicular to it, even at nonzero bank.
    const projection = sb ? Math.hypot(cb, sp * sb) : 1;
    const along = projection ? cb / projection : 1;
    const across = projection ? -sp * sb / projection : 0;
    const limit = Math.max(tyre.bottom - Math.max(nose * sp, main * sp), dt * reach - state.height);
    for (let i = 0; i < count; i++) {
      const row = rows[i];
      row.impulse = 0;
      let bend = 0;
      if (i < 2) {
        const z = i ? main : nose;
        row.bottom = tyre.bottom - z * sp;
        row.contactAft = z * cp + tyre.aft;
        row.contactSide = tyre.side;
        if (centre) locateContact(centre, row, sin, cos);
        row.paved = centre ? pavementFraction(row,
          sin * along + cos * across, cos * along - sin * across, -state.height - row.bottom) : 1;
        row.resistance = row.baseRolling = rolling + (grassRolling - rolling) * (1 - row.paved);
        const y = (tyreRadius - depth) * up - z * sp;
        const x = (tyreRadius - depth) * sb;
        tangent(row.axle, axes, x, y, row.contactAft, along, across);
        tangent(row.lateral, axes, row.contactSide, row.bottom, row.contactAft, -across, along);
        row.grip = tyreFriction;
      } else {
        bend = up * (i === 2
          ? wingPoint(row, hull.wings.left, state.leftTip, state.leftTwist, state, limit)
          : wingPoint(row, hull.wings.right, state.rightTip, state.rightTwist, state, limit));
        if (row.bottom === limit) {
          row.gap = Infinity;
          continue;
        }
      }
      const { contactAft: aft, contactSide: side } = row;
      row.gap = state.height + row.bottom;
      contactRow(row, axes, aft, side, i === 2 ? bend : 0, i === 3 ? bend : 0);
      row.response = null;
    }

    // A pitching or bending wing can change the lowest vertex within a step.
    // Retain the original constraint and add the predicted contact on either
    // side. Reproject that vertex at the start pose so its lever arm,
    // normal velocity and friction all use the same instant. Never add
    // a second friction disk for the same physical point.
    let active = count;
    if (dt && hull.wings) {
      predicted.pitch = state.pitch + dt * (v.q * cb - v.r * sb);
      predicted.bank = state.bank + dt * (v.p + sp * (v.q * sb + v.r * cb) / cp);
      for (let i = 2; i < count; i++) {
        const row = rows[i + 2], left = i === 2;
        row.gap = Infinity;
        row.impulse = 0;
        if (rows[i].gap > dt * reach) continue;
        const floor = -state.height - dt * v.w;
        const bend = up * (left
          ? wingPoint(row, hull.wings.left, state.leftTip + dt * v.leftTipRate, state.leftTwist, predicted, floor)
          : wingPoint(row, hull.wings.right, state.rightTip + dt * v.rightTipRate, state.rightTwist, predicted, floor));
        if (row.bottom === floor || row.vertex === rows[i].vertex) continue;
        const [aft, vertical, span, mode, twistAft, twistUp] = row.vertex;
        const twist = (left ? state.leftTwist : state.rightTwist) ?? 0;
        const y = vertical + (left ? state.leftTip : state.rightTip) * mode + twist * twistUp;
        row.bottom = Infinity;
        includeVertex(row, aft + twist * twistAft, y, span, cp, sp, cb, sb);
        contactRow(row, axes, row.contactAft, row.contactSide, left ? bend : 0, left ? 0 : bend);
        row.gap = state.height + row.bottom;
        row.response = null;
        active = i + 3;
      }
    }

    // Project hard wing constraints and compliant tyres together. Clamp total impulses,
    // not increments: a wing reaction may unload a previously active wheel.
    if (dt > 0) for (let pass = 0; pass < 24; pass++) {
      let change = 0;
      for (const grip of grips) change = Math.max(change, projectPlanar(grip, v, grip.limit, gripFollowSpeed));
      for (let i = 0; i < active; i++) {
        const row = rows[i];
        if (row.gap === Infinity) continue;
        const speed = velocity(row, v);
        const closing = -speed - row.gap / dt;
        if (closing <= 0 && !row.impulse) continue;
        if (!row.response) {
          row.response = response(profile, inertia, axes, row);
          row.inverseMass = velocity(row, row.response);
        }
        const delta = i < 2 && gear
          ? wheelImpulse(row, speed, dt, gear) - row.impulse
          : Math.max(-row.impulse, closing / row.inverseMass);
        row.impulse += delta;
        applyImpulse(v, row.response, delta);
        change = Math.max(change, Math.abs(delta) * row.inverseMass);
      }
      for (let i = 2; i < active; i++) {
        const row = rows[i];
        if (row.gap === Infinity || (!row.impulse && !row.friction)) continue;
        // The no-yaw diagnostic removes the horizontal moment arms in
        // both the point velocity and its transpose (the applied load).
        const left = i % 2 === 0;
        if (!row.friction) {
          if (centre) locateContact(centre, row, sin, cos);
          row.paved = !centre || isOnPavement(row.runwayRight, row.runwayForward);
          row.friction = planarConstraint(profile, inertia, axes,
            omitTipYaw ? 0 : row.contactSide, row.bottom, omitTipYaw ? 0 : row.contactAft,
            left ? row.bend : 0, left ? 0 : row.bend);
        }
        const mu = row.paved ? wingFriction : grassWingFriction;
        // Nearly coincident sticking points otherwise compete to
        // impose two different velocities on one surface patch.
        const other = i < 4 ? i + 2 : i - 2;
        const follow = other < active && rows[other].impulse ? Math.max(sharedSlipSpeed, tipSlipSpeed) : tipSlipSpeed;
        change = Math.max(change, projectPlanar(row.friction, v, row.impulse * mu, follow));
      }
      // Revisit vertical contacts after spin-up changes pitch. Use the
      // accumulated normal impulse so an unloaded axle releases its drag.
      if (!held) for (const wheel of wheels) {
        const { axle, lateral } = wheel;
        if (!wheel.impulse && !axle.impulse && !lateral.impulse) continue;
        prepare(axle, axes);
        if (stiffness) {
          prepare(lateral, axes);
          const slip = tangentSpeed(lateral, v) - lateral.impulse * lateral.inverseMass;
          const hub = tangentSpeed(axle, v);
          const compression = -wheel.gap - dt * velocity(wheel, v);
          const bias = camberSlip(wheel, hub, compression, sinCamber);
          const demand = lateralImpulse(slip - bias * Math.abs(hub), lateral.inverseMass, hub, wheel.impulse, stiffness);
          const side = spinupSideImpulse(demand, slip, hub - axle.impulse * axle.inverseMass,
            wheel.speed, axle.inverseMass, wheel.impulse, wheel.baseRolling);
          const increment = side - lateral.impulse;
          lateral.impulse = side;
          applyImpulse(v, lateral.response, increment);
          change = Math.max(change, Math.abs(increment) * lateral.inverseMass);
          const ratio = wheel.impulse ? side / wheel.impulse : 0;
          // Pay for lateral work through rolling torque. Never recover
          // energy from a lateral slide into the spinning rim.
          wheel.resistance = wheel.baseRolling + Math.max(0, ratio * bias);
          wheel.grip = Math.sqrt(Math.max(0, tyreFriction ** 2 - ratio ** 2));
        }
        const free = tangentSpeed(axle, v) - axle.impulse * axle.inverseMass;
        const next = axleImpulse(free, axle.inverseMass, wheel.speed, wheel.impulse, wheel.grip, wheel.resistance);
        const delta = next - axle.impulse;
        axle.impulse = next;
        applyImpulse(v, axle.response, delta);
        change = Math.max(change, Math.abs(delta) * axle.inverseMass);
      }
      if (change < 1e-9) break;
    }
    for (const wheel of wheels) advanceWheel(wheel, dt, wheel.resistance);
    const [, , left, right] = rows;
    // A vertex can change during compression. Sum forces and moments
    // independently so that a second contact keeps its own lever arm.
    let tipDrag = 0, tipSide = 0, tipYaw = 0, tipWork = 0;
    for (let i = 2; i < active; i++) {
      const row = rows[i];
      if (!row.impulse) continue;
      if (i >= 4) rows[i - 2].impulse += row.impulse;
      const { forward, side, along, across } = row.friction;
      tipDrag -= forward;
      tipSide += side;
      if (!omitTipYaw) tipYaw -= row.contactSide * forward + row.contactAft * side;
      // Impulse dotted with end slip checks dissipation. It is not an
      // integral of the mechanical work through the impact.
      const u = pointSpeed(along, v, v.u), w = pointSpeed(across, v, v.v);
      tipWork += forward * u + side * w;
      observeTip?.({ dt, right: row.runwayRight, forward: row.runwayForward, paved: row.paved,
        arm: row.contactSide, normalNs: row.impulse, slip: Math.hypot(u, w),
        dragNs: -forward, sideNs: side, yawNms: omitTipYaw ? 0 : -row.contactSide * forward - row.contactAft * side });
    }
    const scale = dt ? 1 / dt : 0;
    const tip = left.impulse || right.impulse
      ? (left.impulse > right.impulse ? left : right) : (left.gap < right.gap ? left : right);
    const gapAfter = row => row.gap === Infinity ? Infinity : row.gap + dt * velocity(row, v);
    let wingGap = Math.min(gapAfter(left), gapAfter(right));
    for (let i = 4; i < active; i++) wingGap = Math.min(wingGap, gapAfter(rows[i]));
    let catcherBrakeN = 0, catcherPitchNm = 0;
    for (const grip of grips) {
      catcherBrakeN += Math.hypot(grip.forward, grip.side) * scale;
      catcherPitchNm += (grip.forward * grip.along.q + grip.side * grip.across.q) * scale;
    }
    const frontSideN = front.lateral.impulse * scale;
    const rearSideN = rear.lateral.impulse * scale;
    const tyreYawNm = frontSideN * (front.contactSide * across - front.contactAft * along)
      + rearSideN * (rear.contactSide * across - rear.contactAft * along);
    // Compare the rim and both contact speeds with the same tolerance.
    // Locked but sliding tyres are still moving. Ignore unloaded wheels.
    const wheelsStopped = (front.impulse + rear.impulse > 0) && wheels.every(wheel => !wheel.impulse ||
      (Math.abs(wheel.speed) < restSpeed && Math.abs(tangentSpeed(wheel.axle, v)) < restSpeed &&
        Math.abs(tangentSpeed(wheel.lateral, v)) < restSpeed));
    return { frontPavedFraction: front.paved, rearPavedFraction: rear.paved,
      rollingLimitN: (front.impulse * front.resistance + rear.impulse * rear.resistance) * scale,
      frontSideYawNm: frontSideN * front.lateral.r, rearSideYawNm: rearSideN * rear.lateral.r,
      wheelsStopped, frontSideN, rearSideN, tyreYawNm, tyreSideN: (frontSideN + rearSideN) * along,
      frontRate: velocity(front, v), rearRate: velocity(rear, v),
      catcherBrakeN, catcherPitchNm, frontWheelAngle: front.angle, rearWheelAngle: rear.angle,
      frontRimSpeed: front.speed, rearRimSpeed: rear.speed,
      frontDragN: -front.axle.impulse * scale, rearDragN: -rear.axle.impulse * scale,
      dragPitchNm: (front.axle.q * front.axle.impulse + rear.axle.q * rear.axle.impulse) * scale,
      front: front.impulse * scale, rear: rear.impulse * scale,
      left: left.impulse * scale, right: right.impulse * scale,
      side: tip.contactSide ?? 0, tipDragN: tipDrag * scale, tipSideN: tipSide * scale,
      tipYawNm: tipYaw * scale, tipSlipWorkJ: tipWork,
      wheelGap: Math.min(gapAfter(front), gapAfter(rear)), wingGap };
  };
}
