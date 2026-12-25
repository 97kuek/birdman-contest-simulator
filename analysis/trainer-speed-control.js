// Diagnostic control runs, separate from the measured deck flights.
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { trainerGlideCurve } from '../src/domain/trainer-trim.js';
import { createFlight } from '../src/domain/flight.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { freeGlide, lakeGlide } from './trainer-free-glide.js';

const build=trainerModel(), rows=[];
for (const {speed,incidence,reason} of trainerGlideCurve(aircraftProfile('custom'))) {
  if(reason) continue;
  const profile=aircraftProfile('custom',{designSpeed:speed,tailIncidence:incidence});
  const hull=modelHull(build(profile));
  const initial=createFlight(profile.trainer,hull,{weather:'calm'}).current();
  const lake=lakeGlide(profile,hull,initial.height);
  rows.push({speed,incidence,lakeDistance:lake.distance,lakeSec:lake.duration,
    lakeSpeed10:lake.samples.find(s=>s.t>=10)?.speed,lakeSpeedEnd:lake.samples.at(-1).speed,
    neutral:freeGlide(profile),fast:freeGlide(profile,.5),slow:freeGlide(profile,-.5)});
}
if (process.argv.includes('--json')) console.log(JSON.stringify(rows));
else {
  const status=run=>run.stallAt!=null?'stall '+run.stallAt:run.late.toFixed(4);
  console.table(rows.map(r=>({speed:r.speed,tail:r.incidence,lakeM:r.lakeDistance.toFixed(2),
    neutralError:status(r.neutral),fastError:status(r.fast),slowError:status(r.slow),
    fastSettled:r.fast.settling,slowSettled:r.slow.settling})));
}
