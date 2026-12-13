import { clamp } from './simulation.js';

// The Blender tyre has a 116 mm pitch diameter and a 14 mm section radius.
// Use peripheral speeds in m/s, so the equivalent mass is I / R². The
// rotating mass and unloaded bearing time are estimates, not measurements.
export const tyreRadius = .072;
export const tubeRadius = .014;
const rimRadius = tyreRadius - tubeRadius;
export const wheelSpinMass = .06;
const coastSeconds = 4;
export const tyreFriction = .5;
// Estimates per radian and in m/s. The reference speed keeps the
// slip angle continuous as the aircraft comes to rest.
export const nominalCorneringStiffness = 4;
const lowSpeedReference = .5;

// Small-deflection brush model. The ellipse half-length at each
// transverse strip is h. Integrate the lateral displacement from camber
// (h² - x²) sin(gamma)/(2R) and from unit slip h - x across the ellipse.
// Their ratio is 3π/32 times the centre half-length divided by R.
export function camberSlip(wheel, hub, compression, sinCamber) {
  if (compression <= 0 || !sinCamber || hub * wheel.speed <= 0) return 0;
  // Estimate the fraction of the normal impulse left for rolling
  // after spin-up. A skidding tyre still uses its actual slip velocity.
  const budget = (tyreFriction - wheel.baseRolling) * wheel.impulse;
  const spin = wheelSpinMass * Math.abs(hub - wheel.speed);
  if (spin >= budget) return 0;
  const d = Math.min(tubeRadius, compression);
  const halfLength = Math.sqrt(d * (2 * tyreRadius - d));
  return (1 - spin / budget) * (3 * Math.PI / 32) * (halfLength / tyreRadius) * sinCamber;
}

// Solve the tyre law at the end of the step. For positive incident
// slip the residual is increasing and concave, so Newton steps from
// zero stay between zero and free slip, even for high impact loads.
export function lateralImpulse(free, inverseMass, forward, normal, stiffness) {
  if (!normal || !stiffness || !free) return 0;
  const speed = Math.max(lowSpeedReference, Math.abs(forward));
  const limit = tyreFriction * normal;
  const k = stiffness / tyreFriction;
  const coupling = limit * inverseMass;
  let slip = free / (1 + k * coupling / speed);
  for (let i = 0; i < 6; i++) {
    const ratio = Math.tanh(k * Math.atan(slip / speed));
    const error = slip + coupling * ratio - free;
    if (Math.abs(error) < 1e-11) return -limit * ratio;
    const slope = k * speed * (1 - ratio * ratio) / (speed * speed + slip * slip);
    slip -= error / (1 + coupling * slope);
  }
  return (slip - free) / inverseMass;
}

// During spin-up the sliding tread opposes the two-dimensional slip.
// A tyre which catches up partway through a step can corner normally
// for the rest of the normal impulse. Both phases share one friction circle.
export function spinupSideImpulse(side, slip, hub, rim, inverseMass, normal, rolling) {
  const longitudinal = hub - rim;
  if (!side || !longitudinal) return side;
  const limit = tyreFriction * normal;
  // Usually the tyre already rolls. Avoid normalizing a near-zero vector.
  const along = longitudinal * longitudinal, across = slip * slip;
  if (side * side * (along + across) <= limit * limit * across) return side;
  const sliding = -limit * slip / Math.sqrt(along + across);
  const axial = Math.sqrt(Math.max(0, limit * limit - sliding * sliding));
  // Rim and hub approach one another. Rolling resistance slows spin-up,
  // but helps when the rim is initially turning faster than the hub.
  const closing = axial * (1 + wheelSpinMass * inverseMass)
    - Math.sign(hub * longitudinal) * rolling * normal;
  const required = wheelSpinMass * Math.abs(longitudinal);
  return required >= closing ? sliding : side + required / closing * (sliding - side);
}

export const ROLLING_COEFFICIENT = .025;

// Effective tyre stiffness (N/m), damping (N s/m) and travel (m). Assumed for Ren.
// Limit compression before the rim reaches the ground.
export const landingGear = { stiffness: 135000, damping: 1600, travel: tubeRadius };

// Implicit Kelvin–Voigt reaction on a progressive stroke. Past half
// travel both resistance and damping rise as the tube flattens.
// J = (k dt + c) f(x_next) - c f(x), x_next = x - dt (free + J/m).
export function wheelImpulse(row, speed, dt, gear) {
  const { stiffness, damping, travel } = gear;
  const knee = travel / 2;
  const x = -row.gap;
  const stroke = x > knee ? knee ** 2 / Math.max(travel - x, 1e-9) : Math.max(0, x);
  const sum = stiffness * dt + damping;
  const free = speed - row.impulse * row.inverseMass;
  const coupling = dt * row.inverseMass * sum;
  const elastic = (sum * (x - dt * free) - damping * stroke) / (1 + coupling);
  const excess = x - dt * (free + row.inverseMass * elastic) - knee;
  if (excess <= 0) return Math.max(0, elastic);
  // Stable smaller root of excess = y + b y²/(knee - y).
  const b = coupling / (1 + coupling);
  const root = Math.sqrt((knee - excess) ** 2 + 4 * b * knee * excess);
  const y = 2 * knee * excess / (knee + excess + root);
  return Math.max(0, elastic + (excess - y) / (dt * row.inverseMass));
}

// Support of a circular rim swept by a round tyre. Project the downward
// direction into the wheel plane, then add the tube radius vertically.
// Aft and side are measured from the axle station in level coordinates.
export function tyreContact(depth, cp, sp, cb, sb) {
  const up = cp * cb;
  const inPlane = Math.hypot(up, sp);
  const hub = tyreRadius - depth;
  const rim = inPlane ? rimRadius / inPlane : 0;
  return {
    bottom: hub * up - rimRadius * inPlane - tubeRadius,
    aft: hub * cb * sp + rim * sp * cp * sb ** 2,
    side: (hub - rim * up) * sb,
  };
}

export function tyreClearance(stations, depth, height, pitch, bank = 0) {
  const sin = Math.sin(pitch);
  const bottom = height + tyreContact(depth, Math.cos(pitch), sin, Math.cos(bank), Math.sin(bank)).bottom;
  return { front: bottom - stations[0] * sin, rear: bottom - stations[1] * sin };
}

export function tyreGaps({ front, rear }, out = {}) {
  out.frontCompression = Math.max(0, -front);
  out.rearCompression = Math.max(0, -rear);
  out.wheelGap = Math.max(0, Math.min(front, rear));
  return out;
}

export function wheelFrame(load) {
  return { frontWheelAngle: load.frontWheelAngle, rearWheelAngle: load.rearWheelAngle,
    frontRimSpeed: load.frontRimSpeed, rearRimSpeed: load.rearRimSpeed };
}

export function wheelPose(distance, speed, airTime = 0, release) {
  const coast = -Math.expm1(-airTime / coastSeconds);
  if (release) return {
    frontWheelAngle: release.frontWheelAngle + release.frontRimSpeed * coastSeconds * coast / tyreRadius,
    rearWheelAngle: release.rearWheelAngle + release.rearRimSpeed * coastSeconds * coast / tyreRadius,
    frontRimSpeed: release.frontRimSpeed * (1 - coast), rearRimSpeed: release.rearRimSpeed * (1 - coast),
  };
  const angle = (distance + speed * coastSeconds * coast) / tyreRadius;
  const rimSpeed = speed * (1 - coast);
  return { frontWheelAngle: angle, rearWheelAngle: angle, frontRimSpeed: rimSpeed, rearRimSpeed: rimSpeed };
}

// Signed impulse on the airframe along the runway. Eliminate the tyre
// speed from the rolling constraint. The rolling resistance torque can
// take either sign at rest, but must never start a wheel turning.
export function axleImpulse(free, inverseMass, rimSpeed, normal, grip, rolling) {
  const stop = -free / inverseMass;
  const resistance = clamp(wheelSpinMass * rimSpeed - stop, -rolling * normal, rolling * normal);
  const roll = (wheelSpinMass * (rimSpeed - free) - resistance) / (1 + wheelSpinMass * inverseMass);
  return clamp(roll, -grip * normal, grip * normal);
}

// Advance only after the simultaneous contact solve has converged.
// A wheel that reaches rolling speed early rolls for the rest of the step.
export function advanceWheel(wheel, dt, rolling) {
  if (!wheel.impulse) {
    const coast = -Math.expm1(-dt / coastSeconds);
    wheel.angle += wheel.speed * coastSeconds * coast / tyreRadius;
    wheel.speed *= 1 - coast;
    wheel.rolling = false;
    return;
  }
  const start = wheel.speed;
  const momentum = start * wheelSpinMass - wheel.axle.impulse;
  const resistance = rolling * wheel.impulse;
  const speed = (momentum - clamp(momentum, -resistance, resistance)) / wheelSpinMass;
  const limit = wheel.grip * wheel.impulse;
  // Once rolling, the hub accelerates throughout the step. Only use
  // the spin-up fraction for a wheel that just gripped the surface.
  const fraction = wheel.rolling || !limit ? 1 : Math.min(1, Math.abs(wheel.axle.impulse) / limit);
  wheel.rolling = Math.abs(wheel.axle.impulse) < limit;
  wheel.angle += dt * (speed + (start - speed) * fraction / 2) / tyreRadius;
  // Static contact iteration can leave a few nm/s on a stopped rim.
  wheel.speed = Math.abs(speed) < 1e-7 ? 0 : speed;
}
