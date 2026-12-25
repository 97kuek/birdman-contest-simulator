// Compare identical sensor times and windows. No recorded pilot input exists.
import assert from 'node:assert/strict';
import baseline from './trainer-v6.json' with {type:'json'};
import { readTrial, measurement, torqueAt } from './tatsumi-audit.js';
import { angleSlope } from './tatsumi-log.js';
import { observations, median, rms, round, times } from './tatsumi-observations.js';
import { replayModel, fitShift, stickSequence } from './tatsumi-inverse.js';
import { verticalAir, rising } from './tatsumi-wind.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { createFlight } from '../src/domain/flight.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { observe } from './trainer-pitch-response.js';

const rows=readTrial(process.argv[2],process.argv[3]);
const origin=3.90, hz=120, data=observations(rows,origin);
const profile=aircraftProfile('custom'),hull=modelHull(trainerModel()(profile));
const samples=rows.map(r=>({...r,t:r.time-origin}));
const edge=samples.filter(r=>Math.abs(r.t)<=.2);
const height0=median(edge.map(s=>s.height));
assert.ok(samples.filter(s=>s.t>=0 && s.t<=14).every(s=>s.height===s.barometer));
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function line(points,angle) {
  const slope=angleSlope(points,angle);
  return [round(mean(points.map(s=>angle(s)-s.t*slope))),round(slope)];
}
function at(trace,t,key) {
  const j=t*hz,i=Math.floor(j),a=trace[i][key],b=trace[i+1][key];
  return a==null || b==null ? null : a+(b-a)*(j-i);
}
function assess(m,trace) {
  const atPitch=s=>s.t<0 ? m.launch.rampSampleAt(m.launch.duration+s.t).pitch/rad : at(trace,s.t,'pitch');
  const [pitch,q]=line(edge,atPitch);
  const bins=trace.filter((_,i)=>i%(hz/20)===0);
  const sim=Object.fromEntries(['pitch','speed','height'].map(k=>[k,data.sample(bins.map(s=>s[k]))]));
  const error=(key,i,j)=>sim[key].slice(i,j).map((v,n)=>v-data[key][i+n]);
  const rmse=(i,j)=>Object.keys(sim).map(k=>round(rms(error(k,i,j))));
  const loss=error('height',0,12).map(e=>e-(trace[0].height-height0));
  // Do not select valid echoes using the simulation. Count any missed echoes.
  const echoes=samples.filter(s=>s.t>=2.5 && s.t<=4.5 && s.range>0 && s.range<=8);
  const matched=echoes.filter(s=>at(trace,s.t,'range')!=null);
  const ranges=matched.map(s=>at(trace,s.t,'range')-s.range);
  const slopes=[.15,.2,.25,.3].map(dt=>round(angleSlope(samples.filter(s=>Math.abs(s.t)<=dt),atPitch)));
  const start=trace[0];
  const result={height0:round(start.height),u:round(m.initial.u),w:round(m.initial.w),pitot:round(start.speed),
    theta:round(start.pitch),instant:round(start.rate),pitch,q,slopes,early:rmse(0,12),mid:rmse(19,60),
    loss:round(rms(loss)),echoes:matched.length,total:echoes.length,range:ranges.length?round(rms(ranges)):null};
  return {result,sim};
}

// Vertical air velocity from the measured climb, normal load and pitot.
// Neither IMU gives a direct wind measurement.
function inferredWind(t,air) {
  const obs=measurement(rows,origin+t,{air});
  const front=torqueAt(obs,{custom:true,hip:0});
  if(!front) return null;
  const vertical=verticalAir(obs,front.alpha);
  const climb=angleSlope(samples.filter(s=>Math.abs(s.t-t)<=.45),s=>s.height);
  return round(climb-vertical);
}
const scenarios={legacyWind:{trialWind:null},reference:{},head:{weather:'head'},day:{weather:'day-easy'},rising:{trialWind:rising}};
const summary={},series={v6:baseline};
for(const k of ['pitch','speed','height']) assert.equal(baseline[k].length,times.length);
for(const [name,options] of Object.entries(scenarios)) {
  const m=replayModel({id:'custom',...options});
  const x=fitShift(m,data.sample,data.pitch,{hz});
  const trace=m.replay(x,hz,true,hz);
  const {result,sim}=assess(m,trace);
  // Separate trajectory changes from the freedom to refit the input.
  if(name==='reference'||name==='legacyWind') {
    result.sameInput=assess(m,m.replay(baseline.hip,hz,true,hz)).result.early;
    const zero=baseline.hip.map(()=>0);
    const free=m.replay(zero,hz,true,hz);
    assert.ok(free.slice(0,3*hz+1).every(s=>s.geometric>.45));
    result.noInput=assess(m,free).result.early;
    result.qNoInput=assess(m,free).result.q;
  }
  summary[name]=result;
  series[name]=sim;
  if(name==='reference'||name==='rising'||name==='legacyWind') {
    // Verify the same target through the actual actuator at 10 Hz.
    const flight=createFlight(profile.trainer,hull,{weather:'reference',launch:m.launch});
    for(const {end,command,bodyShift} of stickSequence(x,true)) {
      flight.advanceTo(end,command);
      assert.ok(Math.abs(flight.current().bodyShift-bodyShift)<1e-7);
    }
    assert.equal(flight.samples.length,321);
    const manual=flight.samples.map(observe);
    const [pitch,speed,height]=['pitch','speed','height'].map(k=>{
      const err=data.sample(manual.map(s=>s[k])).map((v,i)=>v-data[k][i]);
      return round(rms(err.slice(0,12)));
    });
    result.manual=[pitch,speed,height];
  }
}
if(process.argv.includes('--csv')) {
  const traces={log:data,...series};
  const keys=['pitch','speed','height'];
  console.log(['time',...Object.keys(traces).flatMap(k=>keys.map(key=>k+'_'+key))].join(','));
  times.forEach((t,i)=>console.log([t,...Object.values(traces).flatMap(a=>keys.map(k=>round(a[k][i])))].join(',')));
} else {
  const real={main:line(edge,s=>s.main),air:line(edge,s=>s.air),height0,
    pitot:median(samples.filter(s=>Math.abs(s.t)<=.25).map(s=>s.pitot)),
    slopes:[.15,.2,.25,.3].map(dt=>round(angleSlope(samples.filter(s=>Math.abs(s.t)<=dt),s=>s.main)))};
  const updraft=[3,4,5,5.5,6,6.5,7,8,9].map(t=>[t,inferredWind(t,false),inferredWind(t,true)]);
  console.log(JSON.stringify({real,summary,updraft}));
}
