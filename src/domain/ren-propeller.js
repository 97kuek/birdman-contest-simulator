import { AIR_DENSITY } from './atmosphere.js';
import { rotorAcceleration } from './ren-drive.js';
import { RAD_PER_RPM, RADIANS_PER_DEGREE as DEG } from './units.js';

// Opposite vertices of the two-blade Blender model, root to tip at 50 mm
// intervals. The drawn twist is illustrative. Infer effective pitch from
// the design advance and the two design balances instead (docs/ren-propeller.md).
export const chordMM = Object.freeze([17, 51, 74, 92, 108, 122, 134, 143, 152, 158, 163,
  167, 169, 169, 168, 166, 163, 158, 153, 146, 139, 130, 121, 111, 101, 89, 78, 65, 52, 37, 17]);
const liftSlope = 2 * Math.PI;
const bladeCount = 2;
const dragCurvature = .018;
const normalDrag = 1.8;
const separationRange = 15 * DEG;

// Direct reference calculation. Integrate the two forces at each strip,
// then find one uniform, axial disk inflow consistent with net thrust.
export function bladeElements(plane, { stallDeg = 11, pitchBiasDeg = 0 } = {}) {
  const radius = plane.radius, area = Math.PI * radius ** 2, dr = radius / chordMM.length;
  const omega = plane.rpm * RAD_PER_RPM;
  const diskSpeed = (plane.speed + Math.sqrt(plane.speed ** 2 + 2 * plane.thrust / (AIR_DENSITY * area))) / 2;
  let liftN = 0, dragN = 0, dragW = 0;
  const strips = chordMM.slice(1).map((width, i) => {
    const r = dr * (i + 1.5);
    const chord = (width + chordMM[i]) / 2000;
    const dA = bladeCount * chord * dr;
    const tangential = omega * r, speed = Math.hypot(tangential, diskSpeed);
    const scale = .5 * AIR_DENSITY * dA * speed;
    liftN += scale * tangential;
    dragN += scale * diskSpeed;
    dragW += scale * speed ** 2;
    return { r, dA, inflow: Math.atan2(diskSpeed, tangential) };
  });
  // P = T * Vdisk + integral(D * W). Effective drag includes unmeasured
  // transmission/profile/swirl losses. Neither coefficient is measured.
  const cd = (plane.power - plane.thrust * diskSpeed) / dragW;
  const cl = (plane.thrust + dragN * cd) / liftN;
  const cd0 = cd - dragCurvature * cl ** 2;
  const stall = stallDeg * DEG;
  for (const strip of strips) strip.pitch = strip.inflow + cl / liftSlope + pitchBiasDeg * DEG;

  // Integrate signed lift and drag once, then use these same two forces
  // for the lever moments, shaft work and in-plane force.
  function sectionLoad({ pitch, dA }, tangential, axial, out) {
    const speed = Math.sqrt(tangential ** 2 + axial ** 2);
    const alpha = pitch - Math.atan2(axial, tangential);
    let lift = liftSlope * alpha, drag = cd0 + dragCurvature * lift ** 2;
    if (Math.abs(alpha) > stall) {
      const attached = Math.sign(alpha) * liftSlope * stall;
      const u = Math.min(1, (Math.abs(alpha) - stall) / separationRange);
      const separated = u * u * (3 - 2 * u);
      const sin = Math.sin(alpha), normal = normalDrag * sin;
      lift = attached + separated * (normal * Math.cos(alpha) - attached);
      drag = cd0 + (1 - separated) * dragCurvature * attached ** 2 + separated * normal * sin;
    }
    const scale = .5 * AIR_DENSITY * speed * dA;
    out.thrust = scale * (lift * tangential - drag * axial);
    out.tangent = -scale * (lift * axial + drag * tangential);
  }

  const stripLoad = { thrust: 0, tangent: 0 };
  function forces(spin, axial, begin = 0, end = strips.length) {
    let thrust = 0, torque = 0, moment = 0, tangent = 0;
    for (let i = begin; i < end; i++) {
      const strip = strips[i];
      sectionLoad(strip, strip.r * spin, axial, stripLoad);
      thrust += stripLoad.thrust;
      moment += strip.r * stripLoad.thrust;
      torque -= strip.r * stripLoad.tangent;
      tangent += stripLoad.tangent;
    }
    return { thrust, torque, moment, tangent };
  }

  function solve(spin, axial) {
    const free = forces(spin, axial);
    if (!free.thrust) return { ...free, induced: 0 };
    // Normal propulsive branch T = 2 rho A vi (V + vi). For windmilling
    // use the low-induction branch. In reverse inflow use static induction
    // as a continuation across the vortex-ring region.
    const sign = Math.sign(free.thrust);
    const mass = 2 * AIR_DENSITY * area;
    let low = 0, high = Math.abs(axial) + radius * spin;
    if (axial > 0 && sign < 0) high = axial / 2;
    for (let i = 0; i < 40; i++) {
      const v = (low + high) / 2;
      const inflow = axial + sign * v;
      const momentum = mass * v * (axial >= 0 ? inflow : v);
      if (sign * forces(spin, inflow).thrust > momentum) low = v;
      else high = v;
    }
    const induced = sign * (low + high) / 2;
    return { ...forces(spin, axial + induced), induced };
  }
  return { solve, forces, sectionLoad, cl, cd, strips };
}

// With fixed section polars, loads scale as density times speed squared.
// Interpolate in the velocity basis so that dissipation remains nonnegative
// even between samples and when the shaft is stationary.
const maps = new WeakMap();
function makeMap(plane) {
  const { solve } = bladeElements(plane);
  const R = plane.radius, trim = Math.atan2(plane.speed, R * plane.rpm * RAD_PER_RPM);
  const nodes = new Map(), step = DEG / 8;
  function point(index) {
    if (nodes.has(index)) return nodes.get(index);
    const angle = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, trim + index * step));
    const c = Math.cos(angle), s = Math.sin(angle);
    const { thrust, torque } = solve(c / R, s);
    const lift = thrust * c + torque / R * s;
    const drag = torque / R * c - thrust * s;
    const node = { angle, lift, drag };
    nodes.set(index, node);
    return node;
  }
  return angle => {
    const index = Math.floor((angle - trim) / step);
    const a = point(index), b = point(index + 1);
    const f = (angle - a.angle) / (b.angle - a.angle);
    return { lift: a.lift + f * (b.lift - a.lift), drag: a.drag + f * (b.drag - a.drag) };
  };
}

export function renPropeller(plane, density) {
  if (!maps.has(plane)) maps.set(plane, makeMap(plane));
  const map = maps.get(plane), R = plane.radius;
  const mass = 2 * density * Math.PI * R ** 2;
  return (omega, axial, watts, inputOmega = omega, budget, state) => {
    const tip = omega * R, speed = Math.sqrt(tip ** 2 + axial ** 2);
    const polar = map(Math.atan2(axial, tip));
    const scale = density / AIR_DENSITY * speed;
    const thrust = scale * (polar.lift * tip - polar.drag * axial);
    const shaftTorque = -R * scale * (polar.lift * axial + polar.drag * tip);
    // Use the interpolated thrust for both the wake and the power balance.
    const induced = axial > 0
      ? 2 * thrust / mass / (axial + Math.sqrt(Math.max(0, axial * axial + 4 * thrust / mass)))
      : Math.sign(thrust) * Math.sqrt(Math.abs(thrust) / mass);
    if (budget) {
      budget.propulsion = thrust * axial;
      budget.shaft = shaftTorque * omega;
      budget.induced = thrust * induced;
      budget.loss = polar.drag * scale * speed ** 2 - budget.induced;
    }
    return { thrust, shaftTorque, induced, acceleration: rotorAcceleration(omega, inputOmega, shaftTorque, watts, state) };
  };
}
