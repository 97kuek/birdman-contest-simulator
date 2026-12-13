// Reproduce the energy checks independently of frame rate or rendering.
import { CRUISE_AIRCRAFT, propellerModel } from '../src/domain/powered-cruise.js';
import { advanceDrive, brakeTorque, propInertia, propTurnsPerCrank } from '../src/domain/ren-drive.js';
import { legModel } from '../src/domain/ren-legs.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const plane = CRUISE_AIRCRAFT.ren, rotor = propellerModel(plane);
const trim = plane.rpm * RAD_PER_RPM;
function energy(s, frame = s) {
  const leg = legModel(s.crankAngle ?? 0, propTurnsPerCrank, frame.pitch, frame.bank)(0);
  return .5 * (propInertia * s.omega ** 2 + leg.inertia * s.inputOmega ** 2) + leg.potential;
}
const budget = {};
rotor(trim, plane.speed, plane.power, trim, budget);
console.log('Cruise (W)', budget);
// Hold axial flow at the design point. Measure the last six pedal cycles.
const ripple = [];
for (const hz of [60, 120, 240, 480]) {
  let s = { omega: trim, inputOmega: trim, crankAngle: 0 };
  const dt = 1 / hz;
  let min = Infinity, max = -Infinity, force = 0, sum = 0;
  for (let i = 0; i < 30 * hz; i++) {
    const start = rotor(s.omega, plane.speed, plane.power);
    const mid = advanceDrive(s, start.shaftTorque, plane.power, dt / 2);
    const load = rotor(mid.omega, plane.speed, plane.power);
    s = advanceDrive(s, load.shaftTorque, plane.power, dt);
    if (i < 25 * hz) continue;
    const rpm = s.omega / RAD_PER_RPM;
    min = Math.min(min, rpm);
    max = Math.max(max, rpm);
    sum += rpm;
    force += load.thrust;
  }
  ripple.push({ hz, min, max, rpm: sum / (5 * hz), thrustN: force / (5 * hz) });
}
console.table(ripple);

// One second at 0 W, then a restart at 300 W in a 7.2 m/s airstream.
const rows = [];
for (const hz of [60, 120, 240, 480]) {
  let s = { omega: trim, inputOmega: trim, propellerAngle: 0, crankAngle: 0, activation: 1 };
  const dt = 1 / hz;
  let work = 0, shaft = 0, brake = 0;
  for (let i = 1; i <= 2 * hz; i++) {
    const target = i > hz ? 300 : 0;
    const advance = (at, seconds) => advanceDrive(s, rotor(at.omega, plane.speed, target, at.inputOmega).shaftTorque, target, seconds);
    const mid = advance(s, dt / 2);
    const next = advance(mid, dt);
    work += next.workRate * dt;
    shaft += rotor(mid.omega, plane.speed, target, mid.inputOmega).shaftTorque * (next.propellerAngle - s.propellerAngle);
    if (!target) brake += brakeTorque * propTurnsPerCrank * (next.crankAngle - s.crankAngle);
    s = next;
    if (i === hz || i * 10 === 11 * hz || i === 2 * hz) {
      const delta = energy(s) - energy({ omega: trim, inputOmega: trim });
      rows.push({ hz, s: i / hz, rpm: s.omega / RAD_PER_RPM, cadence: s.inputOmega / (propTurnsPerCrank * RAD_PER_RPM),
        work, shaft, brake, delta, residual: delta - work - shaft + brake });
    }
  }
}
console.table(rows);

let seed = 1;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
let maxError = 0, excess = 0, overspeed = 0, minSlip = 0;
for (let i = 0; i < 200000; i++) {
  const omega = random() * 25, inputOmega = i % 3 ? random() * omega : omega;
  const axial = random() * 15, power = i % 5 ? random() * 2 * plane.power : 0;
  const dt = 1 / (60 * (1 + i % 4));
  const s = { omega, inputOmega, activation: random(), crankAngle: Math.PI * random(),
    pitch: random() - .5, bank: random() - .5 };
  const torque = rotor(omega, axial, power, inputOmega).shaftTorque;
  const next = advanceDrive(s, torque, power, dt);
  const pedals = propTurnsPerCrank * (next.crankAngle - s.crankAngle);
  const work = power ? next.workRate * dt : -brakeTorque * pedals;
  const delta = energy(next, s) - energy(s);
  maxError = Math.max(maxError, Math.abs(delta - torque * next.propellerAngle - work));
  minSlip = Math.min(minSlip, next.propellerAngle - pedals);
  excess = Math.max(excess, next.workRate - power);
  overspeed = Math.max(overspeed, next.inputOmega - next.omega);
}
console.log({ maxError, excess, overspeed, minSlip });
