import { AIR_DENSITY } from './atmosphere.js';
import { dryWing, renBend, renLiftArm, renWingChord, rollAndBend, spanRatio, wingStations } from './ren-wing.js';

// Thin-airfoil noncirculatory forces (Theodorsen). Per strip the virtual
// mass acts at midchord. It changes acceleration, never weight or trim.
export function wingStrips(visit) {
  const count = 128;
  for (let i = 1; i < wingStations.length; i++) {
    const start = wingStations[i - 1][0], width = (wingStations[i][0] - start) / count;
    for (let j = 0; j < count; j++) {
      const y = start + (j + .5) * width;
      const chord = renWingChord(y);
      visit(y, chord, renBend(y), width, Math.PI * chord ** 2 * width / 4);
    }
  }
}

function airMoments() {
  let mass = 0, roll = 0, pitch = 0, first = 0, rate = 0;
  let heave = 0, coupling = 0, pitchBend = 0, modalMass = 0;
  wingStrips((y, chord, bend, width, dm) => {
    const x = renLiftArm - chord / 4;
    mass += 2 * dm;
    roll += 2 * dm * y * y;
    pitch += 2 * dm * (x * x + chord ** 2 / 32);
    first += 2 * dm * x;
    rate += 2 * dm * (x - chord / 4);
    heave += dm * bend;
    coupling += dm * y * bend;
    pitchBend += dm * x * bend;
    modalMass += dm * bend ** 2;
  });
  return { mass, roll, pitch, first, rate, heave, coupling, pitchBend, modalMass };
}

const air = airMoments();

export function renInertia(profile, density = AIR_DENSITY) {
  // Integrate in reference-span coordinates: every strip is narrower by
  // spanRatio and each factor of its lateral arm scales once more.
  const span = spanRatio(profile);
  density *= span;
  const added = density * air.mass;
  const roll = density * air.roll * span ** 2;
  const modal = dryWing.modalMass * span, heave = dryWing.heave * span;
  const wing = {
    modalMass: modal + density * air.modalMass,
    coupling: (dryWing.coupling * span + density * air.coupling) * span,
  };
  const h = heave + density * air.heave, t = density * air.pitchBend;
  // Eliminate both bending accelerations. Symmetric bending couples to
  // heave and pitch; antisymmetric bending couples only to roll.
  const a = profile.mass + added - 2 * h * h / wing.modalMass;
  const b = density * air.first - 2 * h * t / wing.modalMass;
  const d = profile.pitchInertia + density * air.pitch - 2 * t * t / wing.modalMass;
  const det = a * d - b * b;
  function rollResponse(torque, inertia, structure) {
    const scale = modal / wing.modalMass;
    return rollAndBend(torque, inertia + roll, {
      leftTipAcceleration: scale * structure.leftTipAcceleration,
      rightTipAcceleration: scale * structure.rightTipAcceleration,
    }, wing);
  }

  // M⁻¹ times a generalized impulse. Symmetric heave and pitch see the
  // sum of modal impulses while roll sees their difference.
  function impulseResponse(normalImpulse, pitchImpulse, rollImpulse, left = 0, right = 0, level = false) {
    const sum = (left + right) / wing.modalMass;
    const f = normalImpulse - h * sum, m = pitchImpulse - t * sum;
    const normal = level ? f / a : (d * f - b * m) / det;
    const pitch = level ? 0 : (a * m - b * f) / det;
    const flex = -(h * normal + t * pitch) / wing.modalMass;
    const response = rollAndBend(rollImpulse, profile.rollInertia + roll, {
      leftTipAcceleration: left / wing.modalMass, rightTipAcceleration: right / wing.modalMass,
    }, wing);
    return { normal, pitch, roll: response.p,
      left: flex + response.leftTipRate, right: flex + response.rightTipRate };
  }

  function solve(structure, torque, force, moment, speedTimesQ, gravity, ground = false) {
    // The platform prescribes heave and pitch. Runway starters only
    // constrain the lateral motion, leaving the axle reactions to set pitch.
    const motion = ground ? { p: 0,
      leftTipRate: modal / wing.modalMass * structure.leftTipAcceleration,
      rightTipRate: modal / wing.modalMass * structure.rightTipAcceleration,
    } : rollResponse(torque, profile.rollInertia, structure);
    if (ground === true) return { ...motion, q: moment / profile.pitchInertia };
    // Undo the load model's prescribed base acceleration before solving
    // for actual common acceleration, including thrust, tail and drag.
    const base = (heave * (structure.normal - gravity)
      + density * air.heave * speedTimesQ) / wing.modalMass;
    const sum = motion.leftTipRate + motion.rightTipRate + 2 * base;
    const f = force + added * speedTimesQ - h * sum;
    const m = moment + density * air.rate * speedTimesQ - t * sum;
    const normal = (d * f - b * m) / det;
    const q = (a * m - b * f) / det;
    const correction = base - (h * normal + t * q) / wing.modalMass;
    motion.leftTipRate += correction;
    motion.rightTipRate += correction;
    return { ...motion, normal, q };
  }
  // With the fuselage level, only the two bending coordinates are free.
  // Eliminate them before resolving the axle reaction and rolling friction
  // along the deck. The constrained vertical acceleration is -drop * accel.
  function groundResponse(rate, push, friction, horizontal, drop, held) {
    const mass = profile.mass;
    const reaction = h * (rate.leftTipRate + rate.rightTipRate);
    const extra = (a - mass) * drop;
    const normal = -mass * (drop * rate.u + horizontal * rate.w) + horizontal * reaction;
    const along = mass * (horizontal * rate.u - drop * rate.w) + drop * reaction + push;
    const effective = mass + drop * extra;
    const free = held ? 0 : along / effective;
    const acceleration = held || normal <= horizontal * extra * free ? free
      : (along - friction * normal) / (effective - friction * horizontal * extra);
    const correction = h * drop * acceleration / wing.modalMass;
    return { acceleration, support: normal - horizontal * extra * acceleration,
      pitchAcceleration: rate.q + (b * drop * acceleration - t * (rate.leftTipRate + rate.rightTipRate)) / profile.pitchInertia,
      leftTipRate: rate.leftTipRate + correction, rightTipRate: rate.rightTipRate + correction };
  }

  // Apply the same inverse mass matrix to a unit upward wheel impulse.
  // A simultaneous two-wheel strike constrains pitch as well as heave.
  function wheelImpact(aft, side, w, q, p, level = false) {
    const closing = Math.max(0, aft * q + side * p - w);
    const hit = impulseResponse(1, -aft, -side, 0, 0, level);
    const impulse = closing / (hit.normal - aft * hit.pitch - side * hit.roll);
    return { vertical: impulse * hit.normal, pitch: impulse * hit.pitch, roll: impulse * hit.roll,
      left: impulse * hit.left, right: impulse * hit.right };
  }
  return { solve, groundResponse, impulseResponse, wheelImpact, added, roll };
}
