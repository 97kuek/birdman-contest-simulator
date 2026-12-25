import { aircraftDynamics, releaseState } from './aircraft-dynamics.js';
import { launchProfile } from './launch.js';

// Free air and still pilot. The small positional correction compensates for
// rounding the tail incidence to a real slider tick. Height is cyclic.
export function glideEquilibrium(profile, trim) {
  const launch = launchProfile(1, 0, 0, profile.deckClearance, profile.mass);
  const flow = aircraftDynamics(profile.trainer, launch, {weather:'calm', freezePilot:true});
  const path = -Math.atan(1/trim.glideRatio);
  const s = releaseState(launch,true,false,profile,{pitchRateDeg:0});
  Object.assign(s, {u:trim.speed*Math.cos(path), w:trim.speed*Math.sin(path),
    pitch:trim.alpha+path, bodyShift:trim.bodyShift});
  const loads = flow.loadsAt(s,0);
  loads.groundFactor = 1;
  s.downwash = flow.longitudinal(s,0,loads).induced;
  s.nearWake = s.downwash;
  const {leftTip,rightTip} = loads.structure;
  Object.assign(s,{leftTip,rightTip});
  return {s,flow,launch,path};
}

// Symmetric longitudinal motion, including the spar mode and convected
// downwash. Evaluate the actual flight equations on both sides of trim.
export function longitudinalMatrix({s,flow}, epsilon=1e-5, evaluate) {
  const keys = ['u','w','pitch','q','leftTip','leftTipRate','nearWake','downwash'];
  function rates(key,dx) {
    const pose = {...s,[key]:s[key]+dx};
    pose.rightTip = pose.leftTip;
    pose.rightTipRate = pose.leftTipRate;
    const loads = flow.loadsAt(pose,0);
    loads.groundFactor = 1;
    const r = evaluate ? evaluate(pose,loads) : flow.rates(pose,0,0,0,loads);
    return keys.map(k=>r[k]);
  }
  const residual = Math.max(...rates('u',0).map(Math.abs));
  const columns = keys.map(key=>{
    const a=rates(key,epsilon), b=rates(key,-epsilon);
    return a.map((v,i)=>(v-b[i])/(2*epsilon));
  });
  return {residual,columns};
}

// Faddeev–LeVerrier on Aᵀ (same eigenvalues), then the Routh criterion.
// A nonpositive pivot cannot certify decay of every longitudinal mode.
export function decays(columns) {
  const n = columns.length;
  const coeff = [1];
  let b = columns.map((row,i)=>row.map((_,j)=>Number(i===j)));
  for (let k=1;k<=n;k++) {
    b = columns.map(row=>row.map((_,j)=>row.reduce((sum,v,i)=>sum+v*b[i][j],0)));
    const c = -b.reduce((sum,row,i)=>sum+row[i],0)/k;
    coeff.push(c);
    for (let i=0;i<n;i++) b[i][i]+=c;
  }
  let a=coeff.filter((_,i)=>i%2===0), r=coeff.filter((_,i)=>i%2===1);
  for(let k=1;k<=n;k++) {
    if (!(r[0]>0) || !Number.isFinite(r[0])) return false;
    const next=a.slice(1).map((v,i)=>v-a[0]*(r[i+1]??0)/r[0]);
    a=r;
    r=next;
  }
  return true;
}
