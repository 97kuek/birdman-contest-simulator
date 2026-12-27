import { lakeWaves, surfaceAt } from './lake-waves.js';
import { lowerContact, includeVertex, projectHalfWing, wingFoldDirection } from './wing-contact.js';
import { coastPedals } from './ren-drive.js';
import { windAt, windInHeading } from './weather.js';
import { RADIANS_PER_DEGREE } from './units.js';
import { flaperonDegrees } from './flaperon.js';

// A convex hull of (aft, up) vertices is sufficient for straight, wings-level flight.
export function hull2D(points) {
  const sorted = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function chain(list) {
    const hull = [];
    for (const p of list) {
      while (hull.length > 1) {
        const a = hull.at(-2), b = hull.at(-1);
        if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break;
        hull.pop();
      }
      hull.push(p);
    }
    return hull.slice(0, -1);
  }
  return [...chain(sorted), ...chain(sorted.reverse())];
}

export function hullAtControls(hull, rudderDeg, elevatorDeg = 0, wing, speed) {
  const turn = rudderDeg && hull.fin, pitch = elevatorDeg && hull.elevator;
  const flexible = !!wing && !!hull.wings;
  if (!turn && !pitch && (!flexible || hull.bodySpatial)) {
    return flexible ? { planar: hull.bodyPlanar, spatial: hull.bodySpatial, wings: hull.wings, wing, rudderDeg, speed } : hull;
  }
  let fin = hull.fin ?? [], elevator = hull.elevator ?? [];
  if (turn) {
    const angle = rudderDeg * RADIANS_PER_DEGREE, cos = Math.cos(angle), sin = Math.sin(angle);
    fin = fin.map(([aft, up, side]) => {
      const arm = aft - hull.hingeZ;
      return [hull.hingeZ + cos * arm - sin * side, up, cos * side + sin * arm];
    });
  }
  if (pitch) {
    const angle = elevatorDeg * RADIANS_PER_DEGREE, cos = Math.cos(angle), sin = Math.sin(angle);
    elevator = elevator.map(([aft, up, side]) => {
      const along = aft - hull.elevatorHingeZ, above = up - hull.elevatorHingeUp;
      return [hull.elevatorHingeZ + cos * along - sin * above,
        hull.elevatorHingeUp + sin * along + cos * above, side];
    });
  }
  if (flexible) {
    const spatial = hull.bodyFixed.concat(fin, elevator);
    return { planar: spatial, spatial, wings: hull.wings, wing, rudderDeg, speed };
  }
  return hull.fixed.concat(fin, elevator);
}

export function hullAtRudder(hull, degrees) {
  return hullAtControls(hull, degrees);
}

// Project model vertices about the CG. Banking requires the three-dimensional hull.
export function geometryAt(pitch, hull, bank = 0, surface) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cb = Math.cos(bank), sb = Math.sin(bank);
  const shape = { bottom: Infinity, aft: -Infinity, contactAft: 0, contactSide: 0, tailSide: 0 };
  if (surface) shape.surface = surface;
  for (const [z, y, x = 0] of (((bank || surface) && hull.spatial) || hull.planar || hull)) {
    includeVertex(shape, z, y, x, cp, sp, cb, sb);
  }
  if (hull.wing) {
    const { leftTip, leftTwist, rightTip, rightTwist } = hull.wing;
    const { wings, rudderDeg, speed } = hull;
    const left = wings.flaperons ? flaperonDegrees(rudderDeg, -1, speed) * RADIANS_PER_DEGREE : 0;
    const right = wings.flaperons ? flaperonDegrees(rudderDeg, 1, speed) * RADIANS_PER_DEGREE : 0;
    projectHalfWing(wings.left, leftTip, leftTwist, wingFoldDirection(hull.wing, 'left'), pitch, bank, shape, left);
    projectHalfWing(wings.right, rightTip, rightTwist, wingFoldDirection(hull.wing, 'right'), pitch, bank, shape, right);
  }
  return shape;
}

// Rotate the two blade shells relative to the hub before applying bank.
// Skip vertex projection when even the lowest swept point clears the body.
export function projectRotor(shape, rotor, { pitch, bank, propellerAngle }) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cb = Math.cos(bank), sb = Math.sin(bank);
  const hub = rotor.up * cb * cp - rotor.aft * sp;
  shape.bodyBottom = shape.bottom;
  shape.rotorFloor = hub - rotor.radius * Math.abs(cp) - rotor.thickness * Math.abs(sp) - (shape.surface?.bound ?? 0);
  if (shape.rotorFloor >= shape.bottom) return shape;
  const c = Math.cos(propellerAngle - bank), s = Math.sin(propellerAngle - bank);
  for (const [z, y, x] of rotor.blades) {
    const up = rotor.up * cb + y * c + x * s;
    const vertical = up * cp - (rotor.aft + z) * sp;
    if (vertical >= shape.bottom + (shape.surface?.bound ?? 0)) continue;
    if (lowerContact(shape, vertical, (rotor.aft + z) * cp + up * sp, rotor.up * sb + x * c - y * s)) {
      shape.propellerContact = true;
    }
  }
  return shape;
}

// A descending blade can enter and leave between two dry endpoints.
export function rotorImpactFraction(rotor, from, to, first, last, surfaceDuring) {
  if (Math.min(from.height + first.rotorFloor, to.height + last.rotorFloor) > .01) return Infinity;
  const wet = f => {
    const lerp = key => from[key] + f * (to[key] - from[key]);
    const pose = { pitch: lerp('pitch'), bank: lerp('bank'), propellerAngle: lerp('propellerAngle') };
    const surface = surfaceDuring?.(f);
    return lerp('height') + projectRotor({ bottom: Infinity, surface }, rotor, pose).bottom <= 0;
  };
  const slices = 8;
  for (let j = 1; j <= slices; j++) {
    if (!wet(j / slices)) continue;
    let low = (j - 1) / slices, high = j / slices;
    for (let k = 0; k < 14; k++) {
      const mid = (low + high) / 2;
      if (wet(mid)) high = mid;
      else low = mid;
    }
    return high;
  }
  return Infinity;
}

// Score the tail position from the launch edge. First water contact can be at another vertex.
export function landingMeasurement(last, shape, launch) {
  const sin = Math.sin(last.heading), cos = Math.cos(last.heading);
  const tailRight = last.right - shape.aft * sin + shape.tailSide * cos;
  const tailForward = last.forward - shape.aft * cos - shape.tailSide * sin;
  const contactRight = last.right - shape.contactAft * sin + shape.contactSide * cos;
  const contactForward = last.forward - shape.contactAft * cos - shape.contactSide * sin;
  return {
    tailRight, tailForward, contactRight, contactForward, contactSide: shape.contactSide,
    distance: Math.hypot(tailRight - launch.edgeRight, tailForward - launch.edgeForward),
  };
}

export { WATER_RUNOUT_SECONDS } from './water-entry.js';
import { waterEntry, WATER_RUNOUT_SECONDS } from './water-entry.js';

export function waterRunoutPose(contact, seconds, hull, wind) {
  if (seconds <= 0) return contact;
  const t = Math.min(seconds, WATER_RUNOUT_SECONDS), remaining = 1 - t / WATER_RUNOUT_SECONDS;
  const { failedSide, leftFailure, rightFailure, leftFold, rightFold, leftTip, rightTip, pitchVelocity, bankRate, yaw, ...motion } = waterEntry(contact, hull, t);
  const { pitch, bank, right, forward, height, track, heading, groundSpeed, verticalSpeed } = motion;
  const windTime = (contact.windTime ?? contact.t ?? 0) + t;
  const wing = contact.wing && { ...contact.wing, leftTip, rightTip, leftFold, rightFold, failedSide, leftFailure, rightFailure,
    leftTwist: contact.wing.leftTwist * remaining, rightTwist: contact.wing.rightTwist * remaining };
  const rudderDeg = (contact.rudderDeg ?? 0) * remaining, elevatorDeg = (contact.elevatorDeg ?? 0) * remaining;
  const body = hull.water ?? hull;
  const waves = contact.waveWeather && lakeWaves(contact.waveWeather, contact.gustOffset);
  const surface = waves && surfaceAt(waves, motion, windTime);
  if (typeof wind === 'string') wind = windAt(wind, { right, forward, height, pathLength: contact.pathLength, gustOffset: contact.gustOffset, waveFlow: contact.waveAir && waves?.airAt }, windTime);
  const crosswind = wind.crosswind ?? 0, updraft = wind.updraft ?? 0;
  const speed = Math.hypot(Math.cos(track)*groundSpeed + wind.headwind, Math.sin(track)*groundSpeed + crosswind, verticalSpeed-updraft);
  const shape = geometryAt(pitch, hullAtControls(body, rudderDeg, elevatorDeg, wing, speed), bank, surface);
  if (body.rotor) projectRotor(shape, body.rotor, motion);
  const { bottom } = shape;
  return { ...contact, ...motion, wing, windTime, rudderDeg, elevatorDeg, bottomHeight: height + bottom,
    speed,
    ...windInHeading(wind, heading),
    rollRate: bankRate - yaw * Math.sin(pitch), pitchRate: pitchVelocity*Math.cos(bank) + yaw*Math.sin(bank)*Math.cos(pitch),
    yawRate: yaw*Math.cos(bank)*Math.cos(pitch) - pitchVelocity*Math.sin(bank),
    bodyShift: contact.bodyShift === undefined ? undefined : contact.bodyShift * remaining, shift: contact.shift * remaining,
    ...(contact.cadence !== undefined && coastPedals(contact, t)) };
}
