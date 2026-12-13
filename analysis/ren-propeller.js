// node analysis/ren-propeller.js
import { bladeElements } from '../src/domain/ren-propeller.js';
import { AIR_DENSITY, CRUISE_AIRCRAFT, propellerModel } from '../src/domain/powered-cruise.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const plane = CRUISE_AIRCRAFT.ren;
const trim = plane.rpm * RAD_PER_RPM;
const nominal = bladeElements(plane);
console.log('Equivalent section coefficients', { cl: nominal.cl, cd: nominal.cd });
for (const options of [{}, { pitchBiasDeg: -1 }, { pitchBiasDeg: 1 }, { stallDeg: 9 }, { stallDeg: 13 }]) {
  const { solve } = bladeElements(plane, options);
  const fixed = solve(trim, 0);
  const design = solve(trim, plane.speed);
  let lo = 0, hi = trim;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (solve(mid, plane.speed).torque > 0) hi = mid;
    else lo = mid;
  }
  const idle = solve(hi, plane.speed);
  console.log({ options, staticN: fixed.thrust, staticW: fixed.torque * trim,
    cruiseN: design.thrust, cruiseW: design.torque * trim, freeRPM: hi / RAD_PER_RPM, freeN: idle.thrust });
}

const rotor = propellerModel(plane);
let maxThrustN = 0, maxTorqueNm = 0, maxMomentumResidualN = 0, maxPowerResidualW = 0;
const budget = {};
for (let i = -1800; i <= 1800; i++) {
  const angle = i * Math.PI / 3600;
  const omega = 25 * Math.cos(angle) / plane.radius, axial = 25 * Math.sin(angle);
  const direct = nominal.solve(omega, axial);
  const fast = rotor(omega, axial, 0, 0, budget);
  maxThrustN = Math.max(maxThrustN, Math.abs(direct.thrust - fast.thrust));
  maxTorqueNm = Math.max(maxTorqueNm, Math.abs(direct.torque + fast.shaftTorque));
  const flow = axial >= 0 ? axial + direct.induced : Math.abs(direct.induced);
  const momentum = 2 * AIR_DENSITY * Math.PI * plane.radius ** 2 * direct.induced * flow;
  maxMomentumResidualN = Math.max(maxMomentumResidualN, Math.abs(momentum - direct.thrust));
  const residual = budget.propulsion + budget.loss + budget.induced + budget.shaft;
  maxPowerResidualW = Math.max(maxPowerResidualW, Math.abs(residual));
}
console.log({ maxThrustN, maxTorqueNm, maxMomentumResidualN, maxPowerResidualW });
