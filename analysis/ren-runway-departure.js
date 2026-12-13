import { pathToFileURL } from 'node:url';
import { flightRotorMode } from '../src/application/flight-session.js';
import { createRunwayTrial } from '../src/application/runway-trial.js';
import { nominalCorneringStiffness } from '../src/domain/ren-wheels.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { STEPS_PER_SECOND } from '../src/domain/flight.js';
import { levelRunwayTrack, poweredGroundRoll, SPINUP_SECONDS } from '../src/domain/powered-launch.js';
import { createRunwayDeparture } from '../src/domain/runway-departure.js';
import { startForward, starterForce, startersReleased } from '../src/domain/runway-roll.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';

// Resolve only the crew-guided run at a different rate. Never resample
// the flight integrator or infer an axle load from the rendered height.
export function guidedRun(hz, weather = 'calm', gustOffset = 0) {
  const profile = aircraftProfile('ren');
  const track = levelRunwayTrack(profile, 0, startForward, 0);
  track.rotorMode = flightRotorMode();
  let released = false;
  const roll = poweredGroundRoll(profile, track, weather, gustOffset, undefined, {
    departure: createRunwayDeparture(profile), starterForce: s => released ? 0 : starterForce(s),
  });
  const dt = 1 / hz;
  let s = roll.initialState(-SPINUP_SECONDS);
  for (let i = 0; i < Math.round(hz * SPINUP_SECONDS); i++) s = roll.advance(s, dt, 300, true);
  s.t = 0;
  for (let i = 0; i < 30 * hz; i++) {
    s = roll.advance(s, dt, 300);
    released ||= startersReleased(s);
    if (!s.wheelSupport && s.wheelGap > 0) return s;
  }
  throw new Error('No separation within 30 s');
}

export function measureDeparture(hull, weather, gustOffset, options = {}, observe) {
  const trial = createRunwayTrial(hull, weather, gustOffset, { preSpin: true, ...options });
  let front, rear, reload, lastLoad, peakN = 0, lift;
  for (let i = 0; i <= 28 * STEPS_PER_SECOND; i++) {
    const { sample: s, phase } = trial.advance(i / STEPS_PER_SECOND, 0, 0, 300);
    if (phase !== 'roll' && phase !== 'flight') break;
    observe?.(s);
    if (!s.frontLoadN) front ??= s.t;
    if (!s.rearLoadN) rear ??= s.t;
    if (trial.duration != null && s.wheelLoad > 0) {
      reload ??= s.t;
      lastLoad = s.t;
      peakN = Math.max(peakN, s.frontLoadN + s.rearLoadN);
    }
    lift ??= s.liftOffAt;
  }
  return { front, rear, clear: trial.duration, reload, lastLoad, peakN, lift };
}

// Isolate tyre side force on a skip, leaving the guided run unchanged.
export function skipResponse(hull, weather, offset, departureStiffness) {
  let sideNs = 0, yawNms = 0, peakN = 0, last;
  measureDeparture(hull, weather, offset, { departureStiffness }, s => {
    last = s;
    if (!s.wheelLoad || s.tyreSideN == null) return;
    sideNs += s.tyreSideN / STEPS_PER_SECOND;
    yawNms += s.tyreYawNm / STEPS_PER_SECOND;
    peakN = Math.max(peakN, Math.abs(s.tyreSideN));
  });
  return { peakN, sideNs, yawNms, t: last.t, right: last.right, heading: last.heading * 180 / Math.PI };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const hull = modelHull(createRenAircraft());
  const slip = process.argv.includes('--slip');
  console.log(slip ? 'weather,offset,stiffness,peakSide_N,side_Ns,yaw_Nms,time_s,right_m,heading_deg'
    : 'weather,offset,frontOff_s,rearOff_s,clear_s,reload_s,lastLoad_s,peakReload_N,call_s,clear240_s,clear480_s');
  for (const [weather, offset] of [['calm', 0], ['day-normal', 0], ['day-hard', 1.5], ['night-hard', 3]]) {
    if (slip) {
      for (const k of [0, nominalCorneringStiffness]) {
        const row = Object.values(skipResponse(hull, weather, offset, k));
        console.log([weather, offset, k, ...row.map(x => x.toFixed(5))].join(','));
      }
      continue;
    }
    const stats = measureDeparture(hull, weather, offset);
    const refined = [240, 480].map(hz => guidedRun(hz, weather, offset).t);
    const row = [...Object.values(stats), ...refined];
    console.log([weather, offset, ...row.map(x => x?.toFixed(5))].join(','));
  }
}
