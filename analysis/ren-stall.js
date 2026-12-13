// Re-run the deck roll for each ground model, then vary only the lead
// crank phase at release. A mixed case separates roll history from free flight.
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { createFlight, launchProfile, REN_DESIGN, STEPS_PER_SECOND } from '../src/domain/flight.js';
import { separationHalfChords } from '../src/domain/ren-aerodynamics.js';
import { poweredLaunch, SPINUP_SECONDS } from '../src/domain/powered-launch.js';
import { RADIANS_PER_DEGREE } from '../src/domain/units.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const hull = modelHull(createRenAircraft());
const profile = aircraftProfile('ren');
const base = launchProfile(1, 0, 0, profile.deckClearance);
const weather = 'tail';
const lag = separationHalfChords;
const sweep = process.argv.includes('--sweep');
const phases = sweep ? Array.from({ length: 24 }, (_, i) => 15*i) : [0, 90, 180];

console.log('hz,groundLag,flightLag,phaseDeg,leftLimitS,rightLimitS,maxDetached,maxRollMomentNm,peakTimeS,bank2Deg,height2M,endS,rightM');
for (const [groundLag, separationLag] of [[0,0], [0,lag], [lag,0], [lag,lag], [3,3], [9,9]]) {
  const launch = poweredLaunch(profile, base, weather, 0, groundLag);
  const start = launch.driveAt(SPINUP_SECONDS + launch.duration);
  for (const phase of phases) {
    const first = [null, null];
    let peak = 0, peakTime = 0, detached = 0;
    function observeWingFlow(t, stations, roll) {
      if (t > 2) return;
      for (const s of stations) {
        const side = s.sign < 0 ? 0 : 1;
        const angle = (s.panel.incidence + s.alpha - s.induction) / RADIANS_PER_DEGREE;
        if (angle > s.panel.max) first[side] ??= t;
        detached = Math.max(detached, s.force.detached);
      }
      if (Math.abs(roll) > Math.abs(peak)) {
        peak = roll;
        peakTime = t;
      }
    }
    const releaseDrive = { ...start, crankAngle: start.crankAngle + phase * RADIANS_PER_DEGREE };
    const flight = createFlight(REN_DESIGN, hull, { launch, releaseDrive, weather, separationLag, observeWingFlow });
    flight.advanceTo(2);
    const s = flight.current();
    if (s.t !== 2) throw new Error('Flight ended before the two-second sample');
    flight.advanceTo(35);
    const row = [STEPS_PER_SECOND, groundLag, separationLag, phase, ...first, detached, peak, peakTime,
      s.bank / RADIANS_PER_DEGREE, s.height, flight.time, flight.current().right];
    console.log(row.map(x => x === null ? '' : +x.toFixed(6)).join(','));
  }
}
