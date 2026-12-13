import { legModel, meanCrankInertia } from './ren-legs.js';
import { STEPS_PER_SECOND } from './simulation.js';
import { RAD_PER_RPM } from './units.js';

export const renDriveRating = Object.freeze({ power: 203, rpm: 144 });
export const propTurnsPerCrank = 2;
const shaftPerCrankRPM = propTurnsPerCrank * RAD_PER_RPM;

// Speeds and torques on both sides of the freewheel are referred to the
// propeller shaft. The pedal/leg inertia comes from analysis/ren-crank-inertia.js.
export const lockedInertia = .8;
export const inputInertia = meanCrankInertia / propTurnsPerCrank ** 2;
export const propInertia = lockedInertia - inputInertia;
const minSpeed = renDriveRating.rpm * RAD_PER_RPM / 2; // torque-limited below 36 crank rpm
const activationTime = .010; // onset only, s; stopping is an active opposing torque
export const brakeTorque = renDriveRating.power / (2 * minSpeed); // assumed active pedal arrest

export function pedalPower(request, inputOmega, activation = 1) {
  return request * activation * Math.min(1, inputOmega / minSpeed);
}

export function driveState(sample) {
  return { omega: sample.rpm * RAD_PER_RPM, propellerAngle: sample.propellerAngle ?? 0,
    inputOmega: (sample.cadence ?? sample.rpm / propTurnsPerCrank) * shaftPerCrankRPM,
    crankAngle: sample.crankAngle ?? 0, activation: sample.activation ?? 1 };
}

export function driveSnapshot(state, watts = state.watts) {
  return { rpm: state.omega / RAD_PER_RPM, propellerAngle: state.propellerAngle,
    cadence: state.inputOmega / shaftPerCrankRPM, crankAngle: state.crankAngle,
    reserve: state.reserve, watts, activation: state.activation };
}

// A trim calculation without a crank phase uses the cycle mean. A moving
// pilot contributes the same variable-inertia and gravity terms as pedalMotion.
export function rotorAcceleration(omega, inputOmega, torque, request, state, inertia = propInertia) {
  const motor = request > 0 ? request * (state?.activation ?? 1) / Math.max(minSpeed, inputOmega) : -brakeTorque;
  const free = torque / inertia;
  if (inputOmega < omega) return free;
  const leg = state?.crankAngle === undefined ? null :
    legModel(state.crankAngle, propTurnsPerCrank, state.pitch, state.bank)(0);
  const resistance = leg ? leg.dPotential + .5 * leg.dInertia * inputOmega ** 2 : 0;
  const coupled = (torque + motor - resistance) / (inertia + (leg?.inertia ?? inputInertia));
  return omega ? Math.max(free, coupled) : Math.max(0, free, coupled);
}

// Constant airframe attitude and midpoint shaft torque over one physics step.
// With travel x = (v0+v1) dt/2, balance work against Δ(½Jv² + U).
// Divide by x to avoid the spurious zero root on starting from rest.
function pedalMotion(legs, start, speed, watts, dt, load = 0, rotor = 0) {
  const inertia = start.inertia + rotor;
  const effort = mean => watts > 0 ? watts / Math.max(minSpeed, mean) : -brakeTorque;
  const resistance = start.dPotential + .5 * start.dInertia * speed ** 2;
  const initialTorque = effort(speed) + load - resistance;
  if (!speed && initialTorque <= 0) return { speed: 0, travel: 0, work: 0 };
  let end = Math.max(0, speed + dt * initialTorque / inertia);
  for (let i = 0; i < 10; i++) {
    const mean = (speed + end) / 2, travel = mean * dt;
    const next = legs(travel);
    const variable = travel < 1e-8 ? resistance :
      (next.potential - start.potential + .5 * (next.inertia - start.inertia) * end ** 2) / travel;
    const residual = inertia * (end - speed) + dt * (variable - effort(mean) - load);
    if (Math.abs(residual) < 1e-12) break;
    if (!end && residual > 0) {
      // Find the angle at which the one-way stop absorbs no more work.
      let lo = 0, hi = travel;
      const energy = .5 * inertia * speed ** 2;
      const torque = effort(mean) + load;
      for (let j = 0; j < 40; j++) {
        const x = (lo + hi) / 2;
        if (legs(x).potential - start.potential - torque * x > energy) hi = x;
        else lo = x;
      }
      return { speed: 0, travel: lo, work: effort(mean) * lo };
    }
    const slope = travel < 1e-8 ? inertia : inertia + dt / travel *
      ((next.inertia - start.inertia) * end + dt / 2 * (next.dPotential + .5 * next.dInertia * end ** 2 - variable));
    const powerSlope = watts > 0 && mean > minSpeed ? .5 * watts * dt / mean ** 2 : 0;
    end = Math.max(0, end - residual / (slope + powerSlope));
  }
  const mean = (speed + end) / 2;
  return { speed: end, travel: mean * dt, work: effort(mean) * mean * dt };
}

export function coastPedals(sample, seconds) {
  let crankAngle = sample.crankAngle, speed = sample.cadence * shaftPerCrankRPM;
  while (seconds > 0 && speed > 0) {
    const dt = Math.min(1 / STEPS_PER_SECOND, seconds);
    const legs = legModel(crankAngle, propTurnsPerCrank, sample.pitch, sample.bank);
    const step = pedalMotion(legs, legs(0), speed, 0, dt);
    crankAngle += step.travel / propTurnsPerCrank;
    speed = step.speed;
    seconds -= dt;
  }
  return { cadence: speed / shaftPerCrankRPM, crankAngle };
}

// Interpolate unwrapped phase with the two measured rates as tangents.
// Differentiating the same curve keeps animation and telemetry in step.
function rotationAt(pose, a, b, time, angle, rate) {
  const dt = b.t - a.t, t = (time - a.t) / dt;
  const travel = b[angle] - a[angle];
  const start = a[rate] * RAD_PER_RPM * dt, end = b[rate] * RAD_PER_RPM * dt;
  // With a one-way stop, travel is half the starting rate times
  // the moving interval. Hold the final angle for the rest of the step.
  if (end === 0 && start > 0 && 2 * travel < start) {
    const moving = 2 * travel / start;
    const remaining = t < moving ? 1 - t / moving : 0;
    pose[angle] = b[angle] - travel * remaining ** 2;
    pose[rate] = a[rate] * remaining;
    return;
  }
  const quadratic = 3 * travel - 2 * start - end, cubic = start + end - 2 * travel;
  pose[angle] = a[angle] + t * (start + t * (quadratic + t * cubic));
  pose[rate] = (start + t * (2 * quadratic + t * 3 * cubic)) / (dt * RAD_PER_RPM);
}

// Two independent shafts may both come to rest in a single step.
function coupledAtEnd(sample) {
  return (sample.rpm > 0 || sample.activation > 0) && sample.rpm === propTurnsPerCrank * sample.cadence;
}

// In a step spanning freewheel engagement the relative speed falls
// linearly to zero, then stays zero. Recover that instant from its
// integral (slip) without storing any extra frames.
function engagement(a, b) {
  const gap = (a.rpm - propTurnsPerCrank * a.cadence) * RAD_PER_RPM;
  if (gap <= 0 || !coupledAtEnd(b)) return;
  const travel = b.propellerAngle - a.propellerAngle;
  const slip = travel - propTurnsPerCrank * (b.crankAngle - a.crankAngle);
  // At very small gaps the slip can be below the precision of the
  // accumulated phase. Treat engagement as immediate in this case.
  if (slip <= 0) return { ...a, cadence: a.rpm / propTurnsPerCrank };
  const open = 2 * slip / gap, dt = b.t - a.t;
  if (!(open > 0 && open < dt)) return;
  // Two constant accelerations share the same speed at engagement.
  const rpm = (2 * travel / RAD_PER_RPM - open * a.rpm - (dt - open) * b.rpm) / dt;
  const propellerAngle = a.propellerAngle + .5 * open * (a.rpm + rpm) * RAD_PER_RPM;
  return { t: a.t + open, propellerAngle, rpm, cadence: rpm / propTurnsPerCrank,
    crankAngle: b.crankAngle - (b.propellerAngle - propellerAngle) / propTurnsPerCrank };
}

export function replayDrive(pose, from, to, time) {
  if (from.cadence !== undefined) {
    const t = (time - from.t) / (to.t - from.t);
    pose.activation = from.activation + t * (to.activation - from.activation);
    if (from.reserve !== undefined) pose.reserve = from.reserve + t * (to.reserve - from.reserve);
    const join = engagement(from, to);
    if (join && time > from.t && join.t < to.t) {
      if (time < join.t) to = join;
      else from = join;
    }
  }
  rotationAt(pose, from, to, time, 'propellerAngle', 'rpm');
  if (from.cadence === undefined) return;
  // Once locked, derive both crank quantities from one shaft, even
  // when a long flight has accumulated thousands of revolutions.
  if (coupledAtEnd(to) && from.rpm === from.cadence * propTurnsPerCrank) {
    pose.cadence = pose.rpm / propTurnsPerCrank;
    pose.crankAngle = from.crankAngle + (pose.propellerAngle - from.propellerAngle) / propTurnsPerCrank;
  } else rotationAt(pose, from, to, time, 'crankAngle', 'cadence');
}

// Find the first point at which the freely accelerating pedals catch the rotor.
// During the open interval only the aerodynamic torque acts on the rotor.
function transmit(state, load, watts, dt, attitude, inertia) {
  const { omega, crankAngle = 0 } = state;
  const { pitch, bank } = attitude;
  const speed = Math.min(omega, state.inputOmega ?? omega);
  const free = load / inertia;
  const duration = free < 0 ? Math.min(dt, -omega / free) : dt;
  const spin = duration < dt ? 0 : Math.max(0, omega + free * dt);
  const travel = (omega + spin) * duration / 2;
  if (!speed && !watts) return { spin, travel, input: 0, pedals: 0, work: 0 };

  const legs = legModel(crankAngle, propTurnsPerCrank, pitch, bank);
  const start = legs(0);
  if (speed === omega) {
    const locked = pedalMotion(legs, start, speed, watts, dt, load, inertia);
    if (locked.speed >= spin && (spin > 0 || duration === dt || locked.travel >= travel)) {
      return { spin: locked.speed, travel: locked.travel, input: locked.speed, pedals: locked.travel, work: locked.work };
    }
  }
  const open = pedalMotion(legs, start, speed, watts, dt);
  // If both shafts would stop, the faster shaft can still stop first.
  // Compare stopping times, not integrated angles, to detect that crossing.
  if (open.speed <= spin && (spin > 0 || 2 * open.travel <= speed * duration)) {
    return { spin, travel, input: open.speed, pedals: open.travel, work: open.work };
  }
  // Solve the equality of speeds using work up to the contact. No impulse
  // is needed at engagement, even when it happens between two samples.
  const brake = watts ? 0 : -brakeTorque;
  let lo = 0, hi = duration;
  for (let i = 0; i < 40; i++) {
    const t = (lo + hi) / 2, v = omega + free * t;
    const x = (speed + v) * t / 2;
    const at = legs(x);
    const delta = .5 * (at.inertia * v ** 2 - start.inertia * speed ** 2) + at.potential - start.potential;
    if (delta > watts * Math.min(t, x / minSpeed) + brake * x) lo = t;
    else hi = t;
  }
  const join = Math.max(0, omega + free * hi);
  const pedals = (speed + join) * hi / 2;
  const remaining = x => legs(pedals + x);
  const coupled = pedalMotion(remaining, legs(pedals), join, watts, dt - hi, load, inertia);
  return { spin: coupled.speed, input: coupled.speed,
    pedals: pedals + coupled.travel, travel: (omega + join) * hi / 2 + coupled.travel,
    work: watts * Math.min(hi, pedals / minSpeed) + brake * pedals + coupled.work };
}

export function advanceDrive(state, shaftTorque, target, dt, attitude = state, inertia = propInertia) {
  // Average the rising effort over the step, including a short restart.
  // A zero command actively stops the legs and disengages the drive.
  let activation = target > 0 ? 1 : 0, request = target;
  if (target > 0 && state.activation < 1) {
    const gain = (1 - state.activation) * -Math.expm1(-dt / activationTime);
    activation = state.activation + gain;
    request *= 1 - gain * activationTime / dt;
  }
  const { spin, input, travel, pedals, work } = transmit(state, shaftTorque, request, dt, attitude, inertia);
  return { omega: spin, inputOmega: input, propellerAngle: (state.propellerAngle ?? 0) + travel,
    crankAngle: (state.crankAngle ?? 0) + pedals / propTurnsPerCrank, workRate: Math.max(0, work / dt), activation };
}
