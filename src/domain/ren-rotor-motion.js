import { advanceDrive, propInertia, rotorAcceleration } from './ren-drive.js';

export function coupledRotor(mode) {
  return mode === 'coupled' || mode === 'swirl';
}

// Positive blade phase sweeps the lower blade right: its angular momentum
// points aft. Body rates p,q,r are positive about forward, right and down.
export function rotorGyro({ omega = 0, p, q, r }) {
  const momentum = propInertia * (omega - p);
  return { pitch: momentum * r, yaw: -momentum * q };
}

// At an instantaneous wheel impulse a free rotor keeps its absolute
// spin. The one-way clutch bounds the relative speed at the pedal speed.
export function carryRotorSpin(state, rollChange) {
  state.omega = Math.max(state.inputOmega ?? 0, state.omega + rollChange);
}

// For a shaft impulse C on the airframe, Δp = Δp_free + unit.roll * C.
// J (Δω - Δp) = Q_air dt + C. Eliminate Δp before solving the one-way
// drive, so disengagement, re-engagement and pedal stops use the same J_eff.
export function shaftCoupling(inertia) {
  const unit = inertia.impulseResponse(0, 0, 1);
  const scale = 1 / (1 + propInertia * unit.roll);
  const effective = propInertia * scale;

  function apply(motion, impulse) {
    motion.p += unit.roll * impulse;
    motion.leftTipRate += unit.left * impulse;
    motion.rightTipRate += unit.right * impulse;
  }

  function accelerate(state, angular, shaftTorque, watts) {
    const load = scale * shaftTorque + effective * angular.p;
    const speed = state.omega ?? 0;
    const acceleration = rotorAcceleration(speed, state.inputOmega ?? speed, load, watts, state, effective);
    const reaction = effective * acceleration - load;
    apply(angular, reaction);
    return { acceleration, reaction };
  }

  // The midpoint derivative supplies structural loads, but the transmitted
  // impulse must use actual end speeds, especially across clutch events.
  function step(state, next, rates, dt, transferRider) {
    let applied = rates.reaction * dt;
    function settle() {
      const freeRoll = next.p - state.p - unit.roll * applied;
      const load = scale * rates.shaftTorque + effective * freeRoll / dt;
      const drive = advanceDrive(state, load, rates.watts, dt, state, effective);
      const impulse = effective * (drive.omega - state.omega) - load * dt;
      apply(next, impulse - applied);
      applied = impulse;
      Object.assign(next, drive);
    }
    settle();
    if (transferRider) {
      const before = next.p;
      transferRider(state, next, dt);
      if (next.p !== before) settle();
    }
  }
  return { accelerate, step };
}
