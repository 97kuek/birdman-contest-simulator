// Counterfactuals for a 50 mm wing translation. All distances use the normal
// flight solver, moving surfaces and last-point water scoring.
import assert from 'node:assert/strict';
import { readTatsumiLog } from './tatsumi-log.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { designLoads, trainerStaticProbe } from '../src/domain/aircraft-dynamics.js';
import { BASE_DESIGN, createFlight, poseAt, FLIGHT_LIMIT_SECONDS } from '../src/domain/flight.js';
import { readFlightInstruments } from '../src/domain/flight-instruments.js';
import { launchProfile } from '../src/domain/launch.js';
import { trainerTrim, trainerTailTrim } from '../src/domain/trainer-trim.js';
import { trainerLaunch } from '../src/domain/trainer-launch.js';
import { PILOT_SHIFT, bodyShiftFromCg } from '../src/domain/pilot-shift.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';
import { pullupLog } from '../src/domain/pullup-data.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { createAircraft } from '../src/rendering/aircraft.js';

const logPath=process.argv.slice(2).find(arg=>!arg.startsWith('--'));
if (logPath) {
  const records=readTatsumiLog(logPath);
  for(const sample of pullupLog) {
    const bin=records.filter(row=>Math.abs(row.time-3.90-sample.t)<=.25);
    for (const key of ['pitchDeg','speed','height']) {
      const values=bin.map(row=>row[key]).sort((a,b)=>a-b);
      const mid=(values.length-1)/2;
      const median=(values[Math.floor(mid)]+values[Math.ceil(mid)])/2;
      assert.ok(Math.abs(median-sample[key])<1e-8,key+' at '+sample.t);
    }
  }
  console.log('大会ログと一致',pullupLog.length,'時点 × 3系列');
}

const build=trainerModel();
const f=x=>Number(x.toFixed(3));
function designAt(mount) {
  const p=aircraftProfile('custom',{mount});
  const hull=modelHull(build(p));
  const base=launchProfile(1,0,0,p.deckClearance,p.mass);
  const launch=trainerLaunch(p,base,{weather:'day-easy'});
  const probe=trainerStaticProbe(p);
  const {moment,upwardNormal}=probe(p.cruiseSpeed,0);
  const trim=bodyShiftFromCg(-moment/upwardNormal,p);
  const {cgPercent,npPercent}=designLoads(p);
  const slope=(probe(p.cruiseSpeed,.0001).moment-probe(p.cruiseSpeed,-.0001).moment)/.0002;
  const cmAlpha=slope/(.5*p.airDensity*p.cruiseSpeed**2*p.area*p.chord);
  // Independent force-arm check at zero pitch rate and the reference speed.
  const qS=.5*p.airDensity*p.cruiseSpeed**2*p.area;
  const wingLift=(upwardNormal*p.reference.tailArm - qS*p.chord*p.wingMomentCoefficient)
    /(p.reference.tailArm+p.reference.wingMomentArmChords*p.chord);
  const expected=upwardNormal*p.cg-wingLift*mount/1000;
  assert.ok(Math.abs(moment-expected)<1e-6);
  assert.ok(Math.abs(probe(p.cruiseSpeed,0,trim).moment)<1e-7);
  assert.ok(Math.abs(trim)<PILOT_SHIFT.maxBodyTravel);
  return {mount,p,hull,launch,trim,staticData:{mount,kg:f(p.mass),cgMM:f(1000*p.cg),wingAftMM:f(1000*p.wingAft),
    cgPercent:f(cgPercent),npPercent:f(npPercent),cmAlpha:f(cmAlpha),Nm:f(moment),pilotMM:f(1000*trim)}};
}
const designs=[-50,0,50].map(designAt);
const standard=designs[1];
console.table(designs.map(d=>d.staticData));

function fly(d,launch,controls=[],weather='day-easy') {
  if (weather==='day-easy') launch ??= d.launch;
  const flight=createFlight(d.p.trainer,d.hull,{launch,weather});
  for (const [until,input] of controls) flight.advanceTo(until,input,0);
  flight.advanceTo(FLIGHT_LIMIT_SECONDS);
  return flight.result;
}
const release=standard.launch;
const cases=[
  ['通常',d=>fly(d)],
  ['離台のみ変更',d=>fly(standard,d.launch)],
  ['離台を統一',d=>fly(d,release)],
  ['離台時のqだけ統一',d=>fly(d,{...d.launch,releaseMotion:{...d.launch.releaseMotion,q:release.releaseMotion.q}})],
  ['外形判定を統一',d=>fly({...d,hull:standard.hull})],
  ['同じ引き起こし',d=>fly(d,d.launch,[[.4,0],[2.6,1]])],
  ['重心補正入力',d=>fly(d,d.launch,[[.6,0],[FLIGHT_LIMIT_SECONDS,d.trim/PILOT_SHIFT.maxBodyTravel]])],
];
const rows=[];
for(const [name,trial] of cases) for(const d of designs) {
  const run=trial(d);
  const {samples}=run;
  const at=t=>run.duration>=t?poseAt(run,t):null;
  const end=samples.at(-1);
  rows.push({name,mount:d.mount,m:f(run.distance),s:f(run.duration),pitch2:f(at(2).pitch/rad),
    height3:f(at(3).height),min5:f(Math.min(...samples.filter(s=>s.t<=5).map(s=>s.height))),
    pitchEnd:f(end.pitch/rad),upEnd:f(end.verticalSpeed),peakExcess:f(Math.max(...samples.map(s=>s.stallExcess))/rad)});
}
console.table(rows);

// Change the physical tail before the run. Rebuild the hull and let
// the launch solver compute a fresh release for the new setting.
console.table(designs.map(d=>{
  const {incidence}=trainerTailTrim(d.p);
  assert.ok(Number.isFinite(incidence));
  const p=aircraftProfile('custom',{mount:d.mount,tailIncidence:incidence});
  const {speed,alpha,bodyShift}=trainerTrim(p);
  const {moment}=trainerStaticProbe(p)(speed,alpha);
  const run=fly({p,hull:modelHull(build(p))});
  return {mount:d.mount,tailDeg:incidence,alphaDeg:f(alpha/rad),Nm:f(moment),
    residualMM:f(bodyShift*1000),qDeg:f(run.samples[0].pitchRate/rad),m:f(run.distance),s:f(run.duration)};
}));

// Same clock and corrected pressure/pitot/IMU medians as analysis/physics-audit.js.
// A reconstruction of pilot input is not a recorded displacement.
const reference=createFlight(BASE_DESIGN,modelHull(createAircraft()),{weather:'reference',referenceControl:true});
reference.advanceTo(FLIGHT_LIMIT_SECONDS);
const comparisons=[
  ['竜海・基準操縦',reference.result],
  ['標準自作機・無操作',fly(standard,undefined,[],'reference')],
  ['標準自作機・引き起こし',fly(standard,undefined,[[.6,0],[2.45,1]],'reference')],
];
function instruments(run,t) {
  assert.ok(run.duration>=t);
  const s=poseAt(run,t), meter=readFlightInstruments(s);
  return {pitchDeg:s.pitch/rad,speed:meter.airspeed,height:meter.altitude};
}
const compare=[];
for (const t of [0,1,2,3,5,7,10]) {
  const log=pullupLog.find(s=>s.t===t);
  compare.push({t,name:'竜海・実測',pitch:log.pitchDeg,speed:log.speed,height:log.height});
  for (const [name,run] of comparisons) {
    const s=instruments(run,t);
    compare.push({t,name,pitch:f(s.pitchDeg),speed:f(s.speed),height:f(s.height)});
  }
}
console.table(compare);
console.table(comparisons.map(([name,run])=>{
  const errors=pullupLog.map(row=>{
    const sample=instruments(run,row.t);
    return {pitch:sample.pitchDeg-row.pitchDeg,speed:sample.speed-row.speed,height:sample.height-row.height};
  });
  const rms=k=>f(Math.sqrt(errors.reduce((sum,s)=>sum+s[k]**2,0)/errors.length));
  return {name,pitchRMSE:rms('pitch'),speedRMSE:rms('speed'),heightRMSE:rms('height')};
}));

// Resolve the threshold for touching down before the first recovery.
const sweep=[];
for (let mount=18;mount<=27;mount++) {
  const run=fly(designAt(mount));
  const min=Math.min(...run.samples.filter(s=>s.t<=6).map(s=>s.bottomHeight));
  sweep.push({mount,m:f(run.distance),s:f(run.duration),min6:f(min)});
}
console.table(sweep);
