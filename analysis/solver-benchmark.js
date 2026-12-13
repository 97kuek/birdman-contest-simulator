// CPU only. Use the actual model collision meshes, excluding GLB loading and WebGL.
// Repeat on the same machine and Node version. Report the median, never gate CI on wall time.
import { performance } from 'node:perf_hooks';
import { createFlight, BASE_DESIGN, QX25_DESIGN, REN_DESIGN } from '../src/domain/flight.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const aircraft = [
  ['ryukai', BASE_DESIGN, createAircraft],
  ['qx25', QX25_DESIGN, createQx25Aircraft],
  ['ren', REN_DESIGN, createRenAircraft],
];
const results = [];
for (const [id, design, build] of aircraft) {
  const hull = modelHull(build());
  for (const weather of ['calm', 'day-normal']) {
    const times = [];
    let sample;
    for (let repeat = 0; repeat < 15; repeat++) {
      const flight = createFlight(design, hull, { weather, gustOffset: 3 });
      const start = performance.now();
      for (let frame = 1; frame <= 300; frame++) {
        const t = frame / 30;
        flight.advanceTo(t, t < 1 ? .1 : 0, t > 3 && t <= 4 ? .15 : 0);
        sample = flight.current();
      }
      if (flight.time < 10) throw new Error(id + ' ended at ' + flight.time);
      if (repeat >= 4) times.push(performance.now() - start);
    }
    times.sort((a,b) => a - b);
    results.push({ id, weather, medianMs: +times[5].toFixed(2), speed: +sample.speed.toFixed(6),
      height: +sample.height.toFixed(6), bank: +sample.bank.toFixed(6) });
  }
}
console.table(results);

// Full departures include pre-spin, the rolling start and any landing roll.
// Neutral controls can take the aircraft off the runway in a crosswind.
if (process.argv.includes('--runway')) {
  const { runApproach } = await import('./ren-catcher-approach.js');
  const hull = modelHull(createRenAircraft());
  const cases = [['calm', 0], ['cross', 0], ['day-hard', 1.5], ['night-hard', 2]];
  const rows = cases.map(([weather, gustOffset]) => {
    const costs = [];
    let run;
    for (let repeat = 0; repeat < 18; repeat++) {
      const start = performance.now();
      run = runApproach(hull, weather, gustOffset);
      const elapsedMs = performance.now() - start;
      if (repeat >= 3) costs.push(elapsedMs / run.elapsed);
    }
    costs.sort((a, b) => a - b);
    return { weather, gustOffset, end: run.reason || run.phase, elapsedS: +run.elapsed.toFixed(4),
      forwardM: +run.endForward.toFixed(4), rightM: +run.endRight.toFixed(4),
      medianMsPerSimSecond: +costs[Math.floor(costs.length / 2)].toFixed(3) };
  });
  console.table(rows);
}
