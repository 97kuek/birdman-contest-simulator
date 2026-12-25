// Reproduce the editor's speed/angle choices in the playable launch and
// integration path. Run with --sweep for all 91 ticks, --json for traces.
import { readModel } from './model-fixture.js';
import { createPlatform } from '../src/rendering/platform.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { trainerGlideCurve } from '../src/domain/trainer-trim.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';
import { FlightSession } from '../src/application/flight-session.js';
import { RANKED_WIND } from '../src/application/competition.js';

const sweep=process.argv.includes('--sweep');
const json=process.argv.includes('--json');
const selected=[8.2,8.5,9,9.1,9.5,10,10.5,11,11.5,12,13,14,16];
const deck=createPlatform({shoreDistance:168},await readModel('biwa-platform.glb.gz'));
const build=trainerModel();
const round=n=>+n.toFixed(4);

function longest(samples,ok) {
  let start, max=0;
  for (const s of samples) {
    if (s.t<3 || !ok(s)) {start=undefined;continue;}
    start??=s.t;
    max=Math.max(max,s.t-start);
  }
  return round(max);
}

function trial(hull,p,weather,pull,ratio) {
  const design=p.trainer;
  const session=new FlightSession(hull,weather,()=>RANKED_WIND,undefined,'custom',deck.userData.contact(hull),{design});
  const attempt=session.startAttempt();
  let state;
  for (const [t,command] of (pull?[[.4,0],[2.6,1],[120,0]]:[[120,0]])) {
    state=attempt.advance(session.launch.duration+t,command,0);
    if (state.phase!=='release' && state.phase!=='glide') break;
  }
  const {run}=state;
  if (!run) return {phase:state.phase};
  const {samples}=run;
  const speed=design.designSpeed, sink=speed/Math.hypot(1,ratio);
  const close=s=>Math.abs(s.speed-speed)<=.3;
  const stable=s=>close(s) && Math.abs(s.verticalSpeed-s.updraft+sink)<=.2 &&
    Math.abs(s.pitchRate)<=rad && Math.abs(s.bank)<=5*rad && s.stallExcess<0;
  const stalled=samples.reduce((seconds,s,i)=>seconds+
    (i && samples[i-1].stallExcess>0?s.t-samples[i-1].t:0),0);
  const last=samples.filter(s=>s.t>=Math.max(3,run.duration-5)).map(s=>s.speed);
  return {m:round(run.distance),sec:round(run.duration),release:round(samples[0].speed),
    close:longest(samples,close),stable:longest(samples,stable),stalled:round(stalled),
    ...(last.length && {lastMin:round(Math.min(...last)),lastMax:round(Math.max(...last))}),
    ...(json && {trace:samples.map(s=>[s.t,s.speed,s.height,s.verticalSpeed-s.updraft,s.pitchRate/rad,s.bank/rad,s.stallExcess/rad].map(round))})};
}

const rows=[];
for(const {speed,incidence,glideRatio,reason} of trainerGlideCurve(aircraftProfile('custom'))) {
  if (reason || (!sweep && !selected.includes(speed))) continue;
  const p=aircraftProfile('custom',{designSpeed:speed,tailIncidence:incidence});
  const hull=modelHull(build(p));
  const row={speed,incidence,ratio:round(glideRatio)};
  for (const [name,weather,pull] of [['calm','calm',false],['day','day-easy',false],['night','night-easy',false],['pull','day-easy',true]]) {
    row[name]=trial(hull,p,weather,pull,glideRatio);
  }
  rows.push(row);
}
if(json) console.log(JSON.stringify(rows));
else for(const name of ['calm','day','night','pull']) {
  console.log(name);
  console.table(rows.map(r=>({speed:r.speed,tail:r.incidence,LD:r.ratio,...r[name]})));
}
