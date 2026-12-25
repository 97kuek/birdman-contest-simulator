import { times, median, rms, round, observations } from './tatsumi-observations.js';
import assert from 'node:assert/strict';
import { createFlight } from '../src/domain/flight.js';
import { observe } from './trainer-pitch-response.js';
import { localBalance } from './tatsumi-moment.js';
import { readTatsumiImu, readTatsumiLog } from './tatsumi-log.js';
import { stickSequence, knots, replayModel, fitShift } from './tatsumi-inverse.js';
import { createContactQuery } from '../src/domain/contact-query.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { pronePose, hipLimit, pilotMoments } from '../src/domain/trainer-pilot.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';

const records=readTatsumiLog(process.argv[2]);
const stockHull=modelHull(createAircraft());
const project=createContactQuery(stockHull);
const design=aircraftProfile('custom');
const trainerHull=modelHull(trainerModel()(design));
const custom=createContactQuery(trainerHull);
const observed=observations(records);
// Refit the same bounded hip path for each candidate. Only pitch is
// fitted. Retain speed and height as separate diagnostics.
if(process.argv.includes('--audit')) {
  const audit=[];
  for(const options of [{},{weather:'head'},{weather:'day-easy'},{weather:'head',effort:.85}]) {
    const m=replayModel({id:'custom',project:custom,...options});
    const x=fitShift(m,observed.sample,observed.pitch,{hz:120});
    const score=stats(simulate(m,x));
    audit.push({weather:options.weather??'reference',effort:options.effort??1,gain:options.tailGain??1,flow:options.tailFlowGain??1,angle:options.tailIncidence??0,
      early:score.pitch[0],mid:score.pitch[1],speedEarly:score.speed[0],speedMid:score.speed[1],
      heightEarly:score.height[0],heightMid:score.height[1],hipMM:round(1000*x[knots.indexOf(1.75)])});
  }
  console.table(audit);
  process.exit(0);
}
const model=replayModel({project});
const fit=fitShift(model,observed.sample,observed.pitch,{hz:120});
// Stock knots are equivalent whole-pilot travel. Transfer them as hip
// commands, starting at the trainer’s own release pose.
const trainerModelFit=replayModel({id:'custom',project:custom});
const hipPath=[trainerModelFit.initial.bodyShift,...fit.slice(1)];
const trainerFit=fitShift(trainerModelFit,observed.sample,observed.pitch,{hz:120});
function simulate(model,x,data=observed) {
  const trace=model.replay(x);
  return fromTrace(trace,data);
}
function fromTrace(trace,data=observed) {
  assert.ok(trace.every(s=>(s.clearance??1)>0),'Trajectory reached water');
  const series=key=>data.sample(trace.map(s=>s[key]));
  return {pitch:series('pitch'),speed:series('speed'),height:series('height'),shift:series('shift'),...(trace[0].normal!=null && {normal:series('normal')})};
}
function stats(sim,data=observed) {
  const out={};
  const height=sim.height.map((v,i)=>v-data.height[i]).slice(19,60);
  const bias=height.reduce((a,b)=>a+b)/height.length;
  out.heightBias=round(bias);
  out.heightCentred=round(rms(height.map(x=>x-bias)));
  for(const key of ['pitch','speed','height']) {
    const diff=sim[key].map((x,i)=>x-data[key][i]);
    out[key]=[rms(diff.slice(0,12)),rms(diff.slice(19,60)),Math.max(...sim[key].slice(19,60))-Math.min(...sim[key].slice(19,60))].map(round);
  }
  return out;
}
const raw=readTatsumiImu(process.argv[3]);
assert.equal(raw.length,records.length);
const both=records.map((s,i)=>{
  assert.equal(s.time,raw[i].time);
  assert.equal(s.pitchDeg,raw[i].main);
  return {...s,...raw[i]};
});

function play(trainer,x,stop=16) {
  const plane=trainer?design.trainer:aircraftProfile().design;
  const f=createFlight(plane,trainer?trainerHull:stockHull,{weather:'reference'});
  if(x) {
    for(const {end,command,bodyShift} of stickSequence(x,trainer)) {
      if(end>stop) break;
      f.advanceTo(end,command);
      assert.ok(Math.abs(f.current().bodyShift-bodyShift)<1e-7);
    }
  } else {
    f.advanceTo(.6);
    f.advanceTo(2.45,1);
  }
  f.advanceTo(16);
  assert.equal(f.samples.length,321);
  return fromTrace(f.samples.map(observe));
}
const {u,w,pitch,q}=model.initial;
const transfer=matchedLaunch=>simulate(replayModel({id:'custom',matchedLaunch,project:custom}),hipPath);
const models={
  stock:simulate(model,fit),
  custom:simulate(trainerModelFit,hipPath),
  customRefit:simulate(trainerModelFit,trainerFit),customRefitManual:play(true,trainerFit),
  matched:transfer(model.initial),attitude:transfer({pitch,q}),velocity:transfer({u,w}),
  horizontal:transfer({u}),vertical:transfer({w}),
  pull:play(false),customPull:play(true),
  manual:play(false,fit),customManual:play(true,hipPath),
  stop3:play(false,fit,3),stop5:play(false,fit,5),
};
// A shorter foot support bounds both signs differently. Compare
// constrained fits directly, before the quantised controller stage.
const footFits={};
for(const mm of [0,25,50,75]) {
  const travel=pronePose(hipLimit,mm/1000).travel;
  const forwardTravel=-pronePose(-hipLimit,mm/1000).travel;
  const path=fitShift(trainerModelFit,observed.sample,observed.pitch,{hz:120,travel,forwardTravel});
  footFits[mm]=path;
  models['foot'+mm]=simulate(trainerModelFit,path);
}
const cases={};
for(const [name,options] of Object.entries({
  loose:{travel:.2,rate:.6},fast:{rate:.42},wide:{travel:.16},smooth:{smoothing:2},weak:{smoothing:.5},
  calm:{weather:'calm'},early:{origin:3.7,attitude:{pitchDeg:1.5962,pitchRateDeg:-3.7486}},
  late:{origin:4.1,attitude:{pitchDeg:-3.179,pitchRateDeg:-16.1447}},
  centre:{start:0},halfHz:{},d65:{tailGain:.65},d80:{tailGain:.80},d120:{tailGain:1.2}
})) {
  const m=replayModel({project,...options});
  if('start' in options)m.initial.bodyShift=options.start;
  const data=observations(records,options.origin);
  const x=fitShift(m,data.sample,data.pitch,options);
  const z=simulate(m,x,data);
  cases[name]={x,stats:stats(z,data)};
  if(['loose','d65','d80','d120'].includes(name)) models[name]=z;
}
const force=times.map(t=>{
  if(t<.5) return {};
  const at=options=>localBalance(both,t+3.9,options);
  const base=at({});
  const forceCases={air:{air:true},narrow:{width:.3},broad:{width:.6},
    accUp:{bias:.3},accDown:{bias:-.3},pitotUp:{pitotBias:.3},pitotDown:{pitotBias:-.3},
    dampingLow:{tailGain:.8},dampingHigh:{tailGain:1.2}};
  return {...base,...Object.fromEntries(Object.entries(forceCases).map(([k,v])=>[k,at(v).shift]))};
});
// Replay the local estimate too. No path fitting, just the stick limits.
// First/last unsupported knot uses the nearest available interior estimate.
const localPath=knots.map(t=>{
  if(!t) return model.initial.bodyShift;
  const v=force[Math.round(Math.min(15.5,Math.max(.5,t))*4)-1].shift;
  assert.ok(Number.isFinite(v));
  return v/1000;
});
models.local=play(false,localPath);
const summary=Object.fromEntries(Object.entries(models).map(([k,v])=>[k,stats(v)]));
if(process.argv.includes('--json')) {
  console.log(JSON.stringify({knots,fit,trainerFit,footFits,times,observed,force,models,summary,cases}));
} else if(process.argv.includes('--csv')) {
  const rows=times.map((t,i)=>{
    const hip=trainerFit[knots.indexOf(t)];
    const row={t,...force[i],requiredMM:i?1000*force[i].missing/(design.mass*force[i].normal):null,hipMM:hip==null?null:1000*hip,
      cgMM:hip==null?null:1000*pilotMoments(hip,t).dx*design.trainer.pilot/design.mass};
    for(const [k,group] of Object.entries({log:observed,...models})) {
      for(const key of ['shift','pitch','height','speed','normal']) if(group[key]) row[k+'_'+key]=group[key][i];
    }
    return row;
  });
  const keys=Object.keys(rows[1]);
  console.log(keys.join(','));
  for(const row of rows)console.log(keys.map(k=>row[k]==null?'':round(row[k])).join(','));
} else {
  console.table(knots.map((t,i)=>({t,hipMM:round(1000*trainerFit[i]),mm:round(1000*fit[i]),wide:round(1000*cases.wide.x[i])})));
  console.log('RMSE 0.25–3, RMSE 5–15, range 5–15');
  console.log(summary);
  console.table(times.map((t,i)=>({t,main:force[i].shift,air:force[i].air,fit:models.stock.shift[i]})));
}
