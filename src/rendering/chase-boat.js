import { rigHelmsman } from './people.js';
import { createChaseCourse } from './chase-course.js';
import { lakeWaves } from '../domain/lake-waves.js';
import { GRAVITY } from '../domain/units.js';

// Approximate immersed footprint (metres) and response time (seconds).
// The Blender hull measures 5.30 × 2.22 m at its widest.
const WATERLINE = { length: 4.4, beam: 1.7, lag: .23 };
const STILL = { height: 0, along: 0, across: 0 };

// The camera stays on the mean water level while the hull rides the swell.
export function createChaseBoat(group) {
  group.name = '追走艇';
  const look = rigHelmsman(group);
  const hull = group.getObjectByName('BoatHull');
  const eye = group.getObjectByName('BoatEye');

  // Boats cached before the dedicated markers still have an outboard and propeller.
  const engineOrigin = hull.getObjectByName('BoatEngineOrigin') ?? hull.getObjectByName('Outboard') ?? hull;
  const wakeOrigin = hull.getObjectByName('BoatWakeOrigin') ?? hull.getObjectByName('Outboard_propeller') ?? engineOrigin;

  const positionAt = createChaseCourse();
  let waves, previousWeather, previousOffset;
  function update(samples, time, waveTime, firstLand, stopTime, weather, offset = 0, recovery = 0) {
    if (previousWeather !== weather || previousOffset !== offset) {
      waves = weather && lakeWaves(weather, offset);
      previousWeather = weather;
      previousOffset = offset;
    }
    const state = positionAt(samples, time, firstLand, stopTime, recovery);
    look(weather ? waveTime : 0, state.turn);
    group.position.set(state.right, 0, -state.forward);
    group.rotation.y = -state.heading;
    const support = waves?.support(state, waveTime, WATERLINE) ?? STILL;
    const heel = Math.atan(state.turn * state.speed / GRAVITY) * .48;
    hull.position.y = support.height;
    hull.rotation.set(Math.atan(support.along), 0, Math.atan(support.across) - heel);
    return state.speed;
  }
  return { group, eye, wakeOrigin, engineOrigin, update, get waves(){return waves;} };
}
