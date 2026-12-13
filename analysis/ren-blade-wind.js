import { pathToFileURL } from 'node:url';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { AIR_DENSITY } from '../src/domain/atmosphere.js';
import { bladeWindModel } from '../src/domain/ren-blade-wind.js';
import { renPropeller } from '../src/domain/ren-propeller.js';
import { RAD_PER_RPM, RADIANS_PER_DEGREE } from '../src/domain/units.js';
import { windHeightFactor } from '../src/domain/weather.js';

const plane = aircraftProfile('ren').propulsion;
const runwayHub = plane.shaftHeight + aircraftProfile('ren').deckClearance;

export function bladeWindSweep() {
  const fast = bladeWindModel(plane, AIR_DENSITY);
  const fine = bladeWindModel(plane, AIR_DENSITY, { direct: true });
  const uniform = renPropeller(plane, AIR_DENSITY);
  const errors = { thrust: 0, shaftTorque: 0, moment: 0, induced: 0 };
  const samples = [];
  let count = 0, minLoss = Infinity, maxResidual = 0;
  const cases = [['runway', runwayHub, plane.speed], ['runway', runwayHub, 0],
    ['lake', 9, plane.speed], ['lake', 1.6, plane.speed]];
  for (const [surface, height, speed] of cases) {
    for (const rpm of [0, 70, 109, plane.rpm, 190]) {
      const spin = rpm * RAD_PER_RPM;
      for (const wind of [1.2, -1.2, 2.6, -2.6]) {
        for (let degrees = 0; degrees <= 90; degrees += 5) {
          const vertical = Math.cos(degrees * RADIANS_PER_DEGREE);
          const axialAt = r => speed + wind * windHeightFactor(height - r * vertical, surface);
          const hub = axialAt(0);
          const result = fast(spin, hub, axialAt) ?? { ...uniform(spin, hub, 0), moment: 0 };
          const reference = fine(spin, hub, axialAt);
          for (const key of Object.keys(errors)) {
            errors[key] = Math.max(errors[key], Math.abs(result[key] - reference[key]));
          }
          const { thrust, shaftTorque, moment, induced, propulsion = hub * thrust } = result;
          const flow = hub >= 0 ? hub + induced : Math.abs(induced);
          const momentum = 2 * AIR_DENSITY * Math.PI * plane.radius ** 2 * induced * flow;
          maxResidual = Math.max(maxResidual, Math.abs(thrust - momentum));
          minLoss = Math.min(minLoss, -shaftTorque * spin - propulsion - thrust * induced);
          if (wind === 1.2 && rpm === plane.rpm && degrees % 45 === 0) {
            samples.push({ surface, height, speed, degrees, thrust, watts: -shaftTorque * spin, moment });
          }
          count++;
        }
      }
    }
  }
  return { count, errors, minLoss, maxResidual, samples };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { samples, ...summary } = bladeWindSweep();
  console.table(samples);
  console.log(summary);
}
