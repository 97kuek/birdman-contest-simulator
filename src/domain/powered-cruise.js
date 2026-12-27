import { renPropeller } from './ren-propeller.js';
import { isPowered } from './aircraft-kind.js';
import { halfSpan, NAGOYA_SPAR } from './ren-wing.js';
import { STEPS_PER_SECOND as HZ } from './simulation.js';
import { liftCoefficient, POWERED_SPAN_EFFICIENCY as SPAN_EFFICIENCY } from './aerodynamic-lift.js';
import { AIR_DENSITY } from './atmosphere.js';
import { renAerodynamics } from './ren-aerodynamics.js';
import { lockedInertia, renDriveRating } from './ren-drive.js';
import { GRAVITY, RAD_PER_RPM } from './units.js';

// Design points, not telemetry. Sources and off-design assumptions are in docs/powered-cruise.md.
const ren = Object.freeze({ id: 'ren', name: '聯', mass: 87.7, span: 2 * halfSpan, area: 28.25, speed: 7.2,
  ...renDriveRating, thrust: 22, radius: 1.55, shaftHeight: 1.375, shaftForward: 2.18 });
// A game estimate inspired by the 2016 Nagoya TT winner. No measured
// dimensions. Keep the same chords, section polars, pilot and hub geometry.
const sprintSpan = NAGOYA_SPAR.span;
export const CRUISE_AIRCRAFT = Object.freeze({
  ren,
  nagoya: Object.freeze({ ...ren, id: 'nagoya', name: '名大TT', mass: 83.5, span: sprintSpan, cantilever: true,
    area: ren.area * sprintSpan / ren.span, speed: 8.5, power: 230, thrust: 21.3 }),
  skyron: Object.freeze({ id: 'skyron', name: 'Skyron', mass: 100.6, span: 34, area: 29.01, speed: 7.4,
    power: 216, rpm: 135, thrust: 24, radius: 1.5 }),
});

export { AIR_DENSITY };
const MAX_LIFT_COEFFICIENT = 1.45;

// Ideal actuator disk in axial forward flow: P = 2ρA vi (V + vi)².
// Both the static solution and P/(2ρAV²) bound vi from above. Starting
// at the tighter bound, Newton decreases monotonically on this convex cubic.
export function propellerThrust(diskArea, speed, power, density = AIR_DENSITY) {
  if (power <= 0) return 0;
  const massFactor = 2 * density * diskArea;
  const target = power / massFactor;
  if (speed === 0) return massFactor * Math.cbrt(target) ** 2;
  let induced = Math.min(Math.cbrt(target), target / (speed * speed));
  for (let i = 0; i < 8; i++) {
    const flow = speed + induced;
    const delta = (induced * flow * flow - target) / (flow * (speed + 3 * induced));
    induced -= delta;
    if (Math.abs(delta) <= 1e-13 * induced) break;
  }
  return massFactor * induced * (speed + induced);
}

export function wingPolar(plane, density = AIR_DENSITY) {
  if (isPowered(plane.id)) return renAerodynamics(plane, density).polar;
  const weight = plane.mass * GRAVITY;
  const pressureArea = 0.5 * AIR_DENSITY * plane.speed ** 2 * plane.area;
  const trimLift = weight / pressureArea;
  const aspectRatio = plane.span ** 2 / plane.area;
  const inducedDragFactor = 1 / (Math.PI * SPAN_EFFICIENCY * aspectRatio);
  const parasiteDrag = plane.thrust / pressureArea - inducedDragFactor * trimLift ** 2;
  const liftSlope = 2 * Math.PI / (1 + 2 / (SPAN_EFFICIENCY * aspectRatio));
  return (airspeed, alpha) => {
    const cl = liftCoefficient(trimLift / liftSlope + alpha, liftSlope, MAX_LIFT_COEFFICIENT);
    const qS = 0.5 * density * airspeed ** 2 * plane.area;
    const inducedDrag = qS * inducedDragFactor * cl ** 2;
    return { lift: qS * cl, drag: qS * parasiteDrag + inducedDrag, inducedDrag, parasiteDrag: qS * parasiteDrag };
  };
}

export function propellerModel(plane, density = AIR_DENSITY) {
  if (isPowered(plane.id)) return renPropeller(plane, density);
  const diskArea = Math.PI * plane.radius ** 2;
  const inducedAtTrim = (Math.sqrt(plane.speed ** 2 + 2 * plane.thrust / (AIR_DENSITY * diskArea)) - plane.speed) / 2;
  const trimDiskPower = plane.thrust * (plane.speed + inducedAtTrim);
  const trimOmega = plane.rpm * RAD_PER_RPM;
  // Skyron has only a design-point disk approximation.
  const densityRatio = density / AIR_DENSITY;
  return (omega, axialSpeed, watts) => {
    const spin = omega / trimOmega;
    const shaftTorque = -plane.power / trimOmega * spin ** 2 * densityRatio;
    const diskPower = trimDiskPower * spin ** 3 * densityRatio;
    return {
      acceleration: (watts / Math.max(omega, trimOmega / 2) + shaftTorque) / lockedInertia,
      thrust: propellerThrust(diskArea, Math.max(0, axialSpeed), diskPower, density), shaftTorque,
    };
  };
}

function cruiseForces(plane) {
  const polar = wingPolar(plane);
  const rotor = propellerModel(plane);
  return (state, watts) => {
    const { forward, up, omega } = state;
    const airspeed = Math.hypot(forward, up);
    const pathAngle = Math.atan2(up, forward);
    const { lift, drag } = polar(airspeed, -pathAngle);
    const { thrust, acceleration } = rotor(omega, forward, watts);
    const sin = Math.sin(pathAngle), cos = Math.cos(pathAngle);
    return { thrust, lift, drag, airspeed, rates: {
      forward: (thrust - lift * sin - drag * cos) / plane.mass,
      up: (lift * cos - drag * sin) / plane.mass - GRAVITY,
      omega: acceleration,
      distance: forward, height: up,
    } };
  };
}

function advance(state, rates, dt) {
  return { forward: state.forward + dt * rates.forward, up: state.up + dt * rates.up,
    omega: Math.max(0, state.omega + dt * rates.omega),
    distance: state.distance + dt * rates.distance, height: state.height + dt * rates.height };
}

// Fixed attitude, still air, height relative to the initial cruise altitude.
export function runCruiseTrial(aircraftId, powerAfter30s) {
  const plane = CRUISE_AIRCRAFT[aircraftId];
  if (!Object.hasOwn(CRUISE_AIRCRAFT, aircraftId)) throw new RangeError('Unknown cruise aircraft');
  if (!Number.isFinite(powerAfter30s) || powerAfter30s < 0 || powerAfter30s > plane.power * 2)
    throw new RangeError('Cruise trial input must be between zero and twice design power');
  const forces = cruiseForces(plane);
  let state = { forward: plane.speed, up: 0, omega: plane.rpm * RAD_PER_RPM, distance: 0, height: 0 };
  const samples = [];
  for (let step = 0; step <= 60 * HZ; step++) {
    const watts = step < 30 * HZ ? plane.power : powerAfter30s;
    const current = forces(state, watts);
    if (step % HZ === 0) samples.push({ time: step / HZ, watts, ...state,
      rpm: state.omega / RAD_PER_RPM, speed: current.airspeed,
      lift: current.lift, drag: current.drag, thrust: current.thrust });
    if (step === 60 * HZ) break;
    const mid = advance(state, current.rates, 0.5 / HZ);
    state = advance(state, forces(mid, watts).rates, 1 / HZ);
  }
  return samples;
}
