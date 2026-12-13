import { createAircraft } from '../src/rendering/aircraft.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { createFlight, BASE_DESIGN, REN_DESIGN, QX25_DESIGN, waterRunoutPose } from '../src/domain/flight.js';

const rows = [], sweep = process.argv.includes('--sweep');
for (const [id, design, aircraft] of [
  ['ryukai', BASE_DESIGN, createAircraft],
  ['qx25', QX25_DESIGN, createQx25Aircraft],
  ['ren', REN_DESIGN, createRenAircraft],
]) {
  const hull = modelHull(aircraft());
  for (const weather of ['day-easy', 'day-normal', 'day-hard', 'night-normal']) {
    for (const gustOffset of sweep ? [7.25, 12.4, 22] : [7.25]) {
      for (const input of sweep ? [0, -.25] : [0]) {
        const trial = options => {
          const flight = createFlight(design, hull, { weather, gustOffset, ...options });
          flight.advanceTo(150, input, 0, 0);
          if (!flight.result) throw new Error([id, weather, gustOffset, input, flight.time].join(' '));
          return flight.result;
        };
        const flat = trial({ waves: false });
        const contactOnly = trial({ waveResponse: { airMotion: false, surfaceRelief: false } });
        const clearance = trial({ waveResponse: { airMotion: false } });
        const air = trial({ waveResponse: { surfaceRelief: false } });
        const sea = trial({});
        const hit = sea.samples.at(-1);
        const verticalSpeed = run => waterRunoutPose(run.samples.at(-1), .5, hull, weather).verticalSpeed;
        const change = run => (run.distance - contactOnly.distance) * 1000;
        rows.push({ id, weather, gustOffset, input, levelCm: hit.contactLevel * 100,
          deltaMs: (hit.t - flat.duration) * 1000, deltaM: sea.distance - flat.distance,
          deltaW05: verticalSpeed(sea) - verticalSpeed(flat),
          clearanceMm: change(clearance), airMm: change(air), bothMm: change(sea) });
      }
    }
  }
}
if (sweep) console.log(JSON.stringify(rows));
else console.table(rows.map(row => Object.fromEntries(Object.entries(row)
  .map(([key, value]) => [key, typeof value === 'number' ? +value.toFixed(3) : value]))));
