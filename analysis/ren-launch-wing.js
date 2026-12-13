// Keep the wake, propeller phase and runway controls fixed within each pair.
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { createFlight, launchProfile } from '../src/domain/flight.js';
import { poweredLaunch, parkedWing } from '../src/domain/powered-launch.js';
import { runwayLine } from '../src/domain/ren-wing.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { measureCatcherApproach } from './ren-catcher-approach.js';

const hull = modelHull(createRenAircraft());
const profile = aircraftProfile('ren');
const deck = launchProfile(1, 0, 0, profile.deckClearance);
const round = x => Number(x.toFixed(4));
console.log('Parked tip vs flight outline (m)', round(parkedWing(profile).leftTip));
const rows = [];
for (const weather of ['calm', 'head', 'tail']) {
  const launch = poweredLaunch(profile, deck, weather, 0);
  const wing = launch.releaseWing;
  for (const carry of ['none', 'position', 'both']) {
    const releaseWing = carry === 'none' ? undefined : carry === 'position'
      ? { ...wing, leftTipRate: 0, rightTipRate: 0 } : wing;
    let peak = 0;
    const flight = createFlight(profile.design, hull, { weather, launch: { ...launch, releaseWing },
      observeWingFlow(t, stations, torque) {
        if (t <= 2) peak = Math.max(peak, Math.abs(torque));
      } });
    flight.advanceTo(2);
    const s = flight.current();
    flight.advanceTo(35);
    rows.push({ weather, carry, speed: round(launch.speed), tipM: round(releaseWing?.leftTip ?? 0),
      tipMS: round(releaseWing?.leftTipRate ?? 0), peakRollNm: round(peak),
      height2M: round(s.height), endS: round(flight.time), rightM: round(flight.current().right) });
  }
}
console.table(rows);
console.table([0, runwayLine.takeupN].map(departurePullN => {
  const run = measureCatcherApproach(hull, { departurePullN });
  return { departurePullN, liftS: round(run.lift), callS: round(run.call), touchS: round(run.touch),
    leftAfterS: round(run.left - run.touch), rightAfterS: round(run.right - run.touch), stopS: round(run.stop) };
}));
