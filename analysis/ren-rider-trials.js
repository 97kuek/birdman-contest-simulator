// Same launch with the load transfer isolated, then swap the lead leg.
// Use the actual collision mesh. The auxiliary comparisons affect no UI settings.
import { createFlight, REN_DESIGN } from '../src/domain/flight.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { RADIANS_PER_DEGREE } from '../src/domain/units.js';

const hull = modelHull(createRenAircraft());
for (const weather of ['calm', 'tail']) {
  const start = createFlight(REN_DESIGN, hull, { weather }).current();
  for (const offset of [null, 0, 90, 180]) {
    const f = createFlight(REN_DESIGN, hull, { weather, riderMotion: offset !== null,
      releaseDrive: { ...start, crankAngle: start.crankAngle + (offset ?? 0) * RADIANS_PER_DEGREE } });
    f.advanceTo(2);
    const bank = f.current().bank / RADIANS_PER_DEGREE;
    f.advanceTo(35);
    if (f.time !== 35) throw new Error('Trial ended at ' + f.time);
    console.log(weather, offset ?? 'isolated', 'bank at 2 s (deg)', bank.toFixed(5),
      'right at 35 s (m)', f.current().right.toFixed(4));
    if (weather !== 'calm' || offset > 0) continue;
    f.advanceTo(90);
    const cruise = f.samples.filter(s => s.t > 85);
    for (const key of ['speed', 'verticalSpeed', 'bank', 'pitch']) {
      const values = cruise.map(s => s[key]);
      console.log(key, 'min/mean/max', ...[Math.min(...values),
        values.reduce((sum, x) => sum + x, 0) / values.length, Math.max(...values)].map(x => x.toFixed(6)));
    }
  }
}
