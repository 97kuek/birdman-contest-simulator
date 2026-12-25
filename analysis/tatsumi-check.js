// node analysis/tatsumi-check.js 2025_Tatsumi.csv 2025FlightLog.csv [--csv]
import { readTrial, auditMoment, dynamicBalance, torqueAt, measurement } from './tatsumi-audit.js';
import { runImu, runModel, runComparison, runAcceleration } from './tatsumi-run.js';

const rows=readTrial(process.argv[2],process.argv[3]);
const result=auditMoment(rows);
const scenarios=[runModel(1),runModel(1,'day-easy'),runModel(1,'head')];
const range=Array.from({length:61},(_,i)=>{
  const t=.5+i/20, m=measurement(rows,3.9+t);
  const at=(hip,extra)=>torqueAt(m,{custom:true,hip,...extra}).deficit;
  const front=at(-.1),aft=at(.1);
  return {t,front,aft,unmet:Math.max(0,aft)+Math.min(0,front),
    reduced:at(.1,{pitchGain:result.threshold.pitchGain}),vane:m.vane,alpha:torqueAt(m,{custom:true,hip:0}).alpha};
});
if(process.argv.includes('--csv')) {
  console.log('time,pitot,day,calm,head,t,front,aft,unmet,reduced,vane,alpha,elapsed,wing,rear,pilot');
  const run=rows.filter(r=>r.time<=3.9);
  for(let i=0;i<Math.max(run.length,range.length);i++) {
    const r=run[i];
    const a=r?[r.time,r.pitot,scenarios[1].speed(r.time-3.9),scenarios[0].speed(r.time-3.9),
      scenarios[2].speed(r.time-3.9)]:Array(5);
    const elapsed=scenarios[1].seconds*i/(run.length-1);
    const forces=scenarios[1].forces(elapsed);
    console.log([...a,...(range[i]?Object.values(range[i]):Array(7)),elapsed,forces.pushes[0],forces.pushes[1],forces.drive].join(','));
  }
} else {
  const show=a=>console.table(JSON.parse(JSON.stringify(a,(_,v)=>typeof v==='number'?+v.toFixed(4):v)));
  const {legacyCross,payloadOnly,planar,stock,current,table,threshold,history}=result;
  console.log('Previous cross-model deficit (Nm)',legacyCross);
  console.log('52 kg at 100 mm, other terms held fixed (Nm)',payloadOnly);
  show({planar,stock,current});
  show([3.7,3.9,4.1].map(origin=>{
    const pitot=rows.filter(r=>Math.abs(r.time-origin)<=.25).map(r=>r.pitot).sort((a,b)=>a-b);
    const median=(pitot[Math.floor((pitot.length-1)/2)]+pitot[Math.floor(pitot.length/2)])/2;
    return {origin,median,deficit:torqueAt(measurement(rows,origin+1.75),{custom:true}).deficit};
  }));
  show(rows.filter((r,i)=>r.time>=3.3 && r.time<=4.5 && r.gps!==rows[i-1].gps)
    .map(({time,gps})=>({time,gps})));
  show(table);
  show([threshold]);
  show(history);
  show([{}, {hz:240},{width:.30},{width:.60,start:4.55},{tipOffset:-.15},{tipOffset:.15},{wake0:0}]
    .map(o=>({case:JSON.stringify(o),...dynamicBalance(rows,o)})));
  show([3.7,3.9,4.1].flatMap(end=>[false,true].map(air=>({end,air,...runImu(rows,{air,end})}))));
  show(scenarios.map(m=>runComparison(rows,m)));
  // Independent check on the maximal sprint assumption. Fit only the
  // first 1.30 s of ground acceleration. Never use the edge airspeed.
  const target=(runImu(rows,{end:1.95}).v+runImu(rows,{end:1.95,air:true}).v)/2;
  let lo=.2,hi=1;
  for(let i=0;i<12;i++){
    const mid=(lo+hi)/2,model=runModel(mid,'head');
    if(model.u(1.30-model.seconds)<target) lo=mid;
    else hi=mid;
  }
  console.log('Speed at 1.30 s from start (m/s)',target);
  show([runComparison(rows,runModel((lo+hi)/2,'head'))]);
  show(runAcceleration(rows,scenarios));
  show(range.filter(x=>x.unmet>0));
}
