// Compare the output of two revisions with the same Node version and CPU.
// Hash the whole public state, including the last sample if contact is early.
import { createHash } from 'node:crypto';
import { createFlight, REN_DESIGN } from '../src/domain/flight.js';
import { WEATHER } from '../src/domain/weather.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const sampleHz = 20, durationSeconds = 60;
const hull = modelHull(createRenAircraft());
const scenarios = ['calm', ...Object.keys(WEATHER).filter(key => WEATHER[key].field)];
for (const weather of scenarios) {
  for (const [gustOffset, watts] of [[22, 0], [7.25, 203], [12.4, 300]]) {
    const flight = createFlight(REN_DESIGN, hull, { weather, gustOffset });
    const hash = createHash('sha256');
    let samples = 0;
    while (samples < durationSeconds * sampleHz && !flight.result && !flight.failure && !flight.disqualified) {
      const t = ++samples / sampleHz;
      const pitch = watts === 203 && t < 1 ? .1 : 0;
      const turn = watts === 300 && t > 3 && t < 6 ? .5 : 0;
      flight.advanceTo(t, pitch, turn, watts);
      hash.update(JSON.stringify(flight.current()));
    }
    console.log(weather, gustOffset, watts, samples, flight.result?.duration ?? flight.time, hash.digest('hex'));
  }
}
