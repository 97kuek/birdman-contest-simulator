// Offline input reconstruction. No controller or game code reads the fit.
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { aircraftDynamics, releaseState } from '../src/domain/aircraft-dynamics.js';
import { advanceState, launchProfile, STEPS_PER_SECOND } from '../src/domain/flight.js';
import { rampWingMotion } from '../src/domain/ramp-wing.js';
import { trainerLaunch } from '../src/domain/trainer-launch.js';
import { pilotInertia, PILOT_SHIFT, manualBodyRate, weightShiftRate } from '../src/domain/pilot-shift.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';
import { observe } from './trainer-pitch-response.js';

export const knots = Array.from({length:37},(_,i)=>i<=8?i/4:2+(i-8)/2);
const step=i=>knots[i]-knots[i-1];
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);

export function replayModel({id='ryukai',weather='reference',trialWind,attitude={},matchedLaunch,project,tailGain=1,tailFlowGain=1,effort=1,tailIncidence=0}={}) {
  const p=aircraftProfile(id,{tailIncidence});
  const base=launchProfile(effort,0,0,p.deckClearance,p.mass);
  const launch=p.trainer?trainerLaunch(p,base,{weather,trialWind}):base;
  const flow=aircraftDynamics(p.trainer??p.design,launch,{weather,waveFlow:launch.waveFlow,wind:true,freezePilot:true});
  const initial=releaseState(launch,true,true,p,attitude);
  if (!p.trainer) Object.assign(initial,rampWingMotion(launch,initial,flow.loadsAt,1/STEPS_PER_SECOND).release);
  if (matchedLaunch) {
    for(const k of ['pitch','q','u','w','height']) initial[k]=matchedLaunch[k]??initial[k];
  }
  // Prescribe only the estimated displacement, including dI/dt.
  // All eight longitudinal degrees of freedom of the trainer still evolve.
  function derivative(s,t,rate,loads) {
    const r=flow.rates(s,t,0,0,loads);
    // Torque-only sensitivity at frozen wing loads. Not a new tail polar.
    if(tailGain!==1) {
      const moving=flow.longitudinal(s,t,loads).moment;
      const still=flow.longitudinal({...s,q:0},t,loads).moment;
      const iy=p.trainer?pilotInertia(p,s.bodyShift,0,s.boardingTime).pitch:p.pitchInertia;
      r.q+=(tailGain-1)*(moving-still)/iy;
    }
    // Change only q × lever at the tail. Apply the resulting force as
    // well as the moment, keeping the measured rotation for kinematics.
    if(tailFlowGain!==1) {
      const current=flow.longitudinal(s,t,loads);
      const trial=flow.longitudinal({...s,q:s.q*tailFlowGain},t,loads);
      const {alpha,cp,sp,cb,sb}=loads.air;
      const lift=(trial.lift-current.lift)/p.mass,drag=(trial.drag-current.drag)/p.mass;
      const axial=lift*Math.sin(alpha)-drag*Math.cos(alpha);
      const normal=lift*Math.cos(alpha)+drag*Math.sin(alpha);
      r.u+=axial*cp-normal*cb*sp;
      r.v+=normal*sb;
      r.w+=axial*sp+normal*cb*cp;
      r.q+=(trial.moment-current.moment)/pilotInertia(p,s.bodyShift,0,s.boardingTime).pitch;
    }
    r.bodyShift=rate;
    if(p.trainer) {
      const inertia=pilotInertia(p,s.bodyShift,rate,s.boardingTime);
      const delta=inertia.rate-pilotInertia(p,s.bodyShift,0,s.boardingTime).rate;
      r.q-=s.q*delta/inertia.pitch;
      r.r-=s.r*delta/inertia.yaw;
    }
    return r;
  }
  function replay(x,hz=STEPS_PER_SECOND,full=true,outputHz=20) {
    let s={...initial,bodyShift:x[0]},j=1;
    const dt=1/hz,trace=[];
    for(let i=0;i<=knots.at(-1)*hz;i++) {
      const t=i/hz,loads=flow.loadsAt(s,t);
      if(i%(hz/outputHz)===0) {
        if(!full) trace.push(s.pitch/rad);
        else {
          const {air,structure}=loads;
          const bottom=project?.(s.pitch,s.bank,0,0,{leftTip:s.leftTip,rightTip:s.rightTip,
            leftTwist:structure.leftTwist,rightTwist:structure.rightTwist}).bottom;
          const {upwardNormal}=flow.longitudinal(s,t,loads);
          trace.push({...observe({...s,t,speed:air.speed,headwind:air.headwind,updraft:air.updraft,
            groundSpeed:Math.hypot(s.u,s.v),track:s.heading+Math.atan2(s.v,s.u),
            verticalSpeed:s.w,pitchRate:s.q,yawRate:s.r}),normal:upwardNormal/p.mass,ground:s.u,vertical:s.w,head:air.headwind,geometric:s.height,alpha:air.alpha/rad,
            clearance:s.height+(bottom??0)});
        }
      }
      if(i===knots.at(-1)*hz) break;
      if(t>=knots[j]) j++;
      const rate=(x[j]-x[j-1])/step(j);
      const mid=advanceState(s,derivative(s,t,rate,loads),dt/2,0);
      s=advanceState(s,derivative(mid,t+dt/2,rate,flow.loadsAt(mid,t+dt/2)),dt,0);
    }
    return trace;
  }
  return {initial,replay,launch};
}

// Invert the small, ridge-regularised normal matrix with partial pivoting.
function inverse(a) {
  const n=a.length,m=a.map((row,i)=>[...row,...row.map((_,j)=>Number(i===j))]);
  for(let i=0;i<n;i++) {
    let k=i;
    for(let j=i+1;j<n;j++) if(Math.abs(m[j][i])>Math.abs(m[k][i])) k=j;
    [m[i],m[k]]=[m[k],m[i]];
    const pivot=m[i][i];
    if(!(Math.abs(pivot)>1e-12)) throw Error('Singular input fit');
    for(let j=i;j<2*n;j++) m[i][j]/=pivot;
    for(let r=0;r<n;r++) if(r!==i) {
      const f=m[r][i];
      for(let j=i;j<2*n;j++) m[r][j]-=f*m[i][j];
    }
  }
  return m.map(row=>row.slice(n));
}

// Hildreth's dual coordinate updates project the least-squares step in
// its own metric. Travel and slew bounds apply between knots as well.
function constrainedStep(x,columns,residual,travel,rate,forwardTravel) {
  const H=inverse(columns.map((a,i)=>columns.map((b,j)=>dot(a,b)+(i===j?1:0))));
  const rhs=columns.map(c=>-dot(c,residual));
  const dx=H.map(row=>dot(row,rhs));
  const constraints=[];
  for(let i=0;i<dx.length;i++) for(const sign of [-1,1]) {
    for(const slew of [false,true]) {
      const h=H[i].map((v,j)=>v-(slew && i>0?H[i-1][j]:0));
      const stop=sign>0?travel:forwardTravel;
      const limit=(slew?rate*step(i+1):stop)-sign*(x[i+1]-(slew?x[i]:0));
      const index=slew && i>0?i-1:-1;
      constraints.push({i,index,sign,h,limit,scale:h[i]-(h[index]??0),lambda:0});
    }
  }
  for(let pass=0;pass<4000;pass++) {
    let change=0;
    for(const c of constraints) {
      const err=c.sign*(dx[c.i]-(dx[c.index]??0))-c.limit;
      const d=Math.max(-c.lambda,err/c.scale);
      if(!d) continue;
      change=Math.max(change,Math.abs(d*c.scale));
      c.lambda+=d;
      for(let j=0;j<dx.length;j++) dx[j]-=c.sign*c.h[j]*d;
    }
    if(change<1e-9) return [0,...dx];
  }
  throw Error('Constraint projection did not converge');
}

// sample() returns the same filtered pitch series as target. Other
// channels are intentionally absent from the identification objective.
export function fitShift(model,sample,target,{smoothing=1,travel=PILOT_SHIFT.maxBodyTravel,
  forwardTravel=travel,rate=PILOT_SHIFT.maxBodyRate,hz=60,seed,iterations=7}={}) {
  let x=seed??knots.map(t=>model.initial.bodyShift*Math.exp(-t/.45));
  const residual=y=>{
    const theta=sample(model.replay(y,hz,false));
    const errors=theta.map((v,i)=>v-target[i]);
    for(let i=1;i<y.length;i++) {
      const slope=(y[i]-y[i-1])/step(i);
      errors.push(y[i]*1.5,smoothing*slope);
      if(i>1) errors.push(smoothing*2*(slope-(y[i-1]-y[i-2])/step(i-1)));
    }
    return errors;
  };
  let r=residual(x);
  for(let it=0;it<iterations;it++) {
    const eps=.0001;
    const columns=x.slice(1).map((_,j)=>{
      const trial=x.slice();
      trial[j+1]+=eps;
      return residual(trial).map((v,i)=>(v-r[i])/eps);
    });
    const dx=constrainedStep(x,columns,r,travel,rate,forwardTravel);
    const score=dot(r,r);
    for(let a=1;a>=1/32;a/=2) {
      const trial=x.map((v,i)=>v+a*dx[i]);
      const next=residual(trial);
      if(dot(next,next)<score) {x=trial;r=next;break;}
    }
    if(score-dot(r,r)<1e-5) break;
  }
  if(x.some((v,i)=>!(v<=travel+1e-7 && v>=-forwardTravel-1e-7) || (i && Math.abs(v-x[i-1])>rate*step(i)+1e-7)))
    throw Error('Infeasible motion');
  return x;
}

// Convert knots into an open-loop sequence of manual inputs. This uses only
// the actuator equation. Flight attitude, speed and altitude are never read.
export function stickSequence(x,trainer=false) {
  let bodyShift=x[0],j=1;
  const hz=10,n=STEPS_PER_SECOND/hz,dt=1/STEPS_PER_SECOND;
  const commands=[];
  const rate=(b,t,u)=>trainer?manualBodyRate(b,u):weightShiftRate({bodyShift:b},t,0,u,0,{contestOpening:true});
  for(let i=0;i<hz*knots.at(-1);i++) {
    const end=(i+1)/hz;
    while(end>knots[j]) j++;
    const aim=x[j-1]+(end-knots[j-1])*(x[j]-x[j-1])/step(j);
    let best=Infinity,command,position;
    for(let tick=-50;tick<=50;tick++) {
      const u=tick/50;
      let b=bodyShift;
      for(let k=0;k<n;k++) {
        const t=(n*i+k)/STEPS_PER_SECOND;
        const mid=b+.5*dt*rate(b,t,u);
        b+=dt*rate(mid,t+.5*dt,u);
      }
      const error=Math.abs(b-aim)+1e-10*Math.abs(u);
      if(error<best) {best=error;position=b;command=u;}
    }
    bodyShift=position;
    commands.push({end,command,bodyShift});
  }
  return commands;
}
