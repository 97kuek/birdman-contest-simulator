// Compare the team's pinned CSV to the same virtual instruments at the
// recorded sample times. No fit of aerodynamic constants to this flight.
import assert from 'node:assert/strict';
import { readTatsumiLog, angleSlope } from './tatsumi-log.js';
import { observe, response } from './trainer-pitch-response.js';
import { aircraftProfile, BASE_DESIGN } from '../src/domain/aircraft-profiles.js';
import { TATSUMI_PULLUP } from '../src/domain/pilot-shift.js';
import { createFlight } from '../src/domain/flight.js';
import { createContactQuery } from '../src/domain/contact-query.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const records=readTatsumiLog(process.argv[2]);
const p=aircraftProfile('custom');
const trainerHull=modelHull(trainerModel()(p)), actualHull=modelHull(createAircraft());
const project=createContactQuery(trainerHull);
const round=x=>+x.toFixed(4);
const rms=values=>Math.sqrt(values.reduce((a,v)=>a+v*v,0)/values.length);
const mean=values=>values.reduce((a,v)=>a+v,0)/values.length;
function median(values) {
  const a=values.toSorted((x,y)=>x-y);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
}
const keys=['pitch','speed','height'];
const within=(data,a,b)=>data.filter(s=>s.t>=a && s.t<=b);
const spread=(data,key)=>Math.max(...data.map(s=>s[key]))-Math.min(...data.map(s=>s[key]));
function fitPitch(rows,t) {
  const subset=within(rows,t-.20,t+.20),rate=angleSlope(subset,s=>s.pitch);
  return {pitch:mean(subset.map(s=>s.pitch+rate*(t-s.t))),rate};
}
const rowsAt=origin=>records.map(s=>({...s,t:s.time-origin,pitch:s.pitchDeg}));
const log=rowsAt(3.9);
const {pitch:pitchDeg,rate:pitchRateDeg}=fitPitch(log,0);
const attitude={pitchDeg,pitchRateDeg};
const runs={}, opening={};
function game(custom,{pull=false,referenceControl=false,weather='reference',releaseExperiment,releaseAttitude}={}) {
  const flight=createFlight(custom?p.trainer:BASE_DESIGN,custom?trainerHull:actualHull,
    {weather,referenceControl,releaseExperiment,releaseAttitude});
  if(pull) {flight.advanceTo(TATSUMI_PULLUP.holdUntil);flight.advanceTo(TATSUMI_PULLUP.easeAt,1);}
  flight.advanceTo(120);
  return flight.result.samples.map(observe);
}
runs.ryukai=game(false);
runs.ryukaiMeasured=game(false,{releaseAttitude:attitude});
runs.ryukaiPull=game(false,{pull:true});
runs.ryukaiAuto=game(false,{referenceControl:true});
runs.ryukaiFree=game(false,{referenceControl:true,releaseExperiment:{freeLateral:true}});
runs.custom=game(true);
runs.pull=game(true,{pull:true});
runs.day=game(true,{weather:'day-easy'});
runs.calm=game(true,{weather:'calm'});
const corrected=median(within(log,-.25,.25).map(s=>s.speed));
// The pitot target is an axial reading. Preserve descent rate and use a
// horizontal velocity increment only. This is not a GPS velocity estimate.
function matchPitot(attitude={}) {
  const read=u=>response(p,{initial:{u},attitude,seconds:0})[0].speed;
  const matchU=7+(corrected-read(7))/(read(8)-read(7));
  assert.ok(Math.abs(read(matchU)-corrected)<1e-7);
  return {initial:{u:matchU},attitude};
}
const variants={
  pitchOnly:{attitude:{pitchDeg}}, rateOnly:{attitude:{pitchRateDeg}}, both:{attitude},
  pitot:matchPitot(), measured:matchPitot(attitude), centre:{centre:true},
  feedbackOnly:{feedback:true}, small:{pull:true,vertical:.25}, large:{pull:true,vertical:1},
  refine:{hz:240}, releaseLevel:{attitude:{pitchDeg:0,pitchRateDeg:0}},
  damping150:{gain:1.5},damping200:{gain:2},drag120:{dragScale:1.2},
  pullMeasured:{pull:true,attitude},pullDamping150:{pull:true,gain:1.5},
  feedback:{pull:true,feedback:true},feedbackMeasured:{pull:true,feedback:true,attitude},
};
for(const [name,opts] of Object.entries(variants)) {
  try {runs[name]=response(p,{...opts,project});}
  catch(e){throw new Error(name,{cause:e});}
}
// Verify the sensitivity harness follows the unmodified game exactly.
for(const name of ['custom','pull']) {
  const copy=response(p,{pull:name==='pull',project,snapshot:s=>Object.assign(opening,s)});
  for(const [i,s] of copy.entries()) for(const k of [...keys,'rate','shift']) {
    assert.ok(Math.abs(s[k]-runs[name][i][k])<1e-7,name+' '+s.t+' '+k+' '+s[k]+' vs '+runs[name][i][k]);
  }
}

function at(trace,t) {
  assert.ok(t>=0 && t<=trace.at(-1).t,'Truncated comparison window');
  const i=Math.floor(t*20),a=trace[i],b=trace[i+1]??a;
  const f=(t-a.t)/(b.t-a.t||1);
  return Object.fromEntries([...keys,'rate','shift'].map(k=>[k,a[k]+(b[k]-a[k])*f]));
}
// Use complete windows only. Centred derivatives are Euler pitch rates,
// not the body-axis q gyro or a derivative of a filtered envelope.
function series(rows,trace,end=15) {
  const out=[];
  for(let i=1;i<=4*end;i++) {
    const t=i/4;
    const bin=within(rows,t-.25,t+.25).map(s=>trace?{t:s.t,...at(trace,s.t)}:s);
    out.push({t,...Object.fromEntries(keys.map(k=>[k,median(bin.map(s=>s[k]))])),
      rate:fitPitch(bin,t).rate});
  }
  return out;
}
const observed=series(log);
assert.ok(observed.every(s=>Object.values(s).every(Number.isFinite)));
const table={};
function describe(points) {
  const after=within(points,5,15);
  const min=within(points,.25,3).reduce((a,b)=>a.pitch<b.pitch?a:b);
  const err=(key,a,b)=>rms(points.slice(4*a-1,4*b).map((s,i)=>s[key]-observed[i+4*a-1][key]));
  return {min:min.pitch,minT:min.t,rate075:points[2].rate,early:err('pitch',.25,3),
    mid:err('pitch',5,15),hErr:err('height',5,15),rateErr:err('rate',5,15),vErr:err('speed',5,15),
    post:spread(within(points,7,15),'pitch'),pitchRange:spread(after,'pitch'),vRange:spread(after,'speed'),hRange:spread(after,'height')};
}
table.log=describe(observed);
const points={log:observed};
for(const [name,trace] of Object.entries(runs)) {
  points[name]=series(log,trace);
  table[name]=describe(points[name]);
}
const shiftRange=Object.fromEntries(Object.entries(runs).map(([name,data])=>{
  const values=within(data,5,15).map(s=>s.shift);
  return [name,[Math.min(...values),Math.max(...values)]];
}));
const sensitivity=[];
for (const origin of [3.7,3.9,4.1]) {
  const rows=rowsAt(origin),measured=series(rows);
  const {pitch,rate}=fitPitch(rows,0);
  const row={origin,pitch,rate,range:spread(within(measured,5,15),'pitch')};
  for(const [key,opts] of Object.entries({neutral:{},pull:{pull:true},feedback:{pull:true,feedback:true}})) {
    const sim=series(rows,response(p,{...opts,project,attitude:{pitchDeg:pitch,pitchRateDeg:rate}}));
    row[key]=spread(within(sim,5,15),'pitch');
  }
  sensitivity.push(row);
}
const late=series(log,null,53);
const launch=Object.fromEntries(['ryukai','custom','pitot'].map(name=>[name,runs[name][0]]));
if(process.argv.includes('--csv')) {
  console.log('name,t,pitch,speed,height,rate');
  for(const [name,series] of Object.entries(points)) {
    for(const s of series) console.log([name,s.t,...[...keys,'rate'].map(k=>round(s[k]))].join(','));
  }
} else if(process.argv.includes('--json')) {
  console.log(JSON.stringify({launch,attitude,table,points,sensitivity,late,shiftRange,opening},(_,v)=>typeof v==='number'?round(v):v));
} else {
  const format=row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,round(v)]));
  console.table(Object.fromEntries(Object.entries(launch).map(([k,v])=>[k,format(v)])));
  console.table(Object.fromEntries(Object.entries(table).map(([k,v])=>[k,format(v)])));
  console.table(sensitivity.map(format));
  console.log(format(opening));
  console.table(shiftRange);
  for(const [start,end] of [[5,15],[15,25],[25,35],[35,45],[45,53]]) {
    console.log(start,end,...keys.map(key=>round(spread(within(late,start,end),key))));
  }
}
