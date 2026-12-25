// Usage: node analysis/tatsumi-wind-check.js 2025_Tatsumi.csv 2025FlightLog.csv
import { readTrial,measurement,torqueAt } from './tatsumi-audit.js';
import { gpsTrack,verticalAir,vaneAlpha,rising } from './tatsumi-wind.js';
import { angleSlope } from './tatsumi-log.js';
import { observations,median,rms,round } from './tatsumi-observations.js';
import { replayModel,fitShift } from './tatsumi-inverse.js';

const origin=3.9,hz=120;
const rows=readTrial(...process.argv.slice(2)).map(r=>({...r,t:r.time-origin}));
const data=observations(rows),gps=gpsTrack(rows,origin);
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const around=(t,r=.45)=>rows.filter(s=>Math.abs(s.t-t)<=r);
const slope=t=>angleSlope(around(t),s=>s.barometer);
const at=(trace,t,key)=>trace[Math.round(t*hz)][key];
const grid=(start,end,dt)=>Array.from({length:Math.round((end-start)/dt)},(_,i)=>start+(i+.5)*dt);
const csv=process.argv.includes('--csv');
const show=(name,x)=>!csv && console.log(name,JSON.stringify(x,(_,v)=>typeof v==='number'?round(v):v));
function sensor(t,air=false) {
  const o=measurement(rows,origin+t,{air});
  // No pressure or range information in the direct vane estimate.
  const vane=offset=>verticalAir(o,vaneAlpha(o,offset));
  const a=torqueAt(o,{custom:true,hip:0})?.alpha;
  return {normal:o.normal,vane,alpha:vaneAlpha(o),inferred:a,load:verticalAir(o,a)};
}
const traces={};
let common;
for(const [name,trialWind] of [['reference',undefined],['rising',rising]]) {
  const m=replayModel({id:'custom',trialWind});
  const x=fitShift(m,data.sample,data.pitch,{hz});
  common??=x;
  traces[name]=m.replay(x,hz,true,hz);
  if(trialWind) traces.fixed=m.replay(common,hz,true,hz);
}
const points=grid(3,15,.25).map(t=>({t,main:sensor(t),air:sensor(t,true)}));
for(const [name,tr] of Object.entries(traces)) {
  const sample=key=>data.sample(tr.filter((_,j)=>j%6===0).map(s=>s[key]));
  const residual=key=>sample(key).slice(19,60).map((v,i)=>v-data[key][19+i]);
  const errors=residual('height');
  const bias=mean(errors);
  const load=points.filter(s=>s.t<8).map(s=>{
    const value=mean(around(s.t).map(r=>at(tr,r.t,'normal')));
    return [value-s.main.normal,value-s.air.normal];
  });
  const delta=(a,b,key)=>at(tr,b,key)-at(tr,a,key);

  show(name,{height:rms(errors),bias,centered:rms(errors.map(x=>x-bias)),
    pitch:rms(residual('pitch')),pitot:rms(residual('speed')),
    normal:[0,1].map(i=>rms(load.map(d=>d[i]))),rise:delta(4,7,'geometric'),
    speed:delta(4,7,'speed'),ground:delta(4,7,'ground')});
}
for(const [start,end] of [[3,4],[4,7],[5,6],[7,9],[9,15]]) {
  const p=points.filter(s=>s.t>start&&s.t<end);
  const avg=f=>mean(p.map(f));
  show([start,end],{pressure:avg(s=>slope(s.t)),vane:avg(s=>s.main.vane(0)),load:avg(s=>s.main.load),
    angle:[avg(s=>s.main.alpha),avg(s=>s.main.inferred)],normal:[avg(s=>s.main.normal),avg(s=>s.air.normal),
      ...Object.values(traces).map(tr=>avg(s=>at(tr,s.t,'normal')))]});
}
const level=(t,key)=>median(around(t,.2).map(s=>s[key]));
for(const [a,b] of [[3,5],[4,7],[5,7],[7,10],[10,15]]) {
  const fixes=gps.filter(s=>s.t>a-.5&&s.t<b+.5);
  const start=fixes[0],end=fixes.at(-1);
  const rise=end.gpsHeight-start.gpsHeight;
  const wind=(delay=0,offset=0,air=false)=>{
    const v=grid(start.t-delay,end.t-delay,.1).map(t=>{
      const o=measurement(rows,origin+t,{air});
      return verticalAir(o,vaneAlpha(o,offset));
    });
    return rise/(end.utc-start.utc)-mean(v);
  };
  show('GPS '+a+'-'+b,{t:[start.t,end.t],rise,ground:mean(fixes.slice(1).map(x=>x.horizontal)),
    pressure:['mainDps','underDps','airDps'].map(k=>level(end.t,k)-level(start.t,k)),
    wind:wind(),angle:[wind(0,-1),wind(0,1)],lag:[wind(-.5),wind(.5)],air:wind(0,0,true),
    sim:Object.values(traces).map(tr=>at(tr,end.t,'geometric')-at(tr,start.t,'geometric'))});
}
if(csv) {
  console.log('t,gps,baro,ref,rise,main,air,baseForce,riseForce');
  const zero=gps.find(s=>Math.abs(s.t-4)<.5);
  for(const s of gps.filter(s=>s.t>2&&s.t<15)) {
    console.log([s.t,s.gpsHeight-zero.gpsHeight,...Array(7).fill('')].join(','));
  }
  const models=[traces.reference,traces.rising];
  for(const {t,main,air} of points) {
    const relative=models.map(tr=>at(tr,t,'geometric')-at(tr,zero.t,'geometric'));
    const normal=models.map(tr=>mean(around(t).map(r=>at(tr,r.t,'normal'))));
    console.log([t,'',level(t,'barometer')-level(zero.t,'barometer'),...relative,main.normal,air.normal,...normal].join(','));
  }
}
