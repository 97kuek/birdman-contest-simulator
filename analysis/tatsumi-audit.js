// Local balance only. Never export inferred inputs to the game.
import assert from 'node:assert/strict';
import { readTatsumiLog, readTatsumiImu } from './tatsumi-log.js';
import { localBalance, localPitch } from './tatsumi-moment.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { aircraftDynamics, releaseState } from '../src/domain/aircraft-dynamics.js';
import { launchProfile } from '../src/domain/launch.js';
import { pilotInertia, cgShiftFromBody } from '../src/domain/pilot-shift.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

export function readTrial(team,raw) {
  const samples=readTatsumiLog(team), sensors=readTatsumiImu(raw);
  assert.equal(samples.length,sensors.length);
  let heading=-samples[0].yaw;
  return samples.map((r,i)=>{
    const sensor=sensors[i];
    assert.equal(sensor.time,r.time);
    assert.equal(sensor.main,r.pitchDeg);
    assert.equal(sensor.pitot,r.speed);
    heading+=((-r.yaw-heading+540)%360)-180;
    return {...r,...sensor,heading};
  });
}

const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const base=aircraftProfile(), launch=launchProfile();


// Reconstruct body angular rates before evaluating Euler's pitch equation.
export function measurement(records,time,{width=.45,air=false,lateral=true,pitotBias=0,normalBias=0}={}) {
  const rows=records.filter(s=>Math.abs(s.time-time)<=width);
  const avg=k=>mean(rows.map(r=>r[k]));
  const {pitch,q:theta,qdot:thetaDot}=localPitch(rows,time,air?'air':'main');
  const {pitch:bank,q:phi}=localPitch(rows,time,'roll');
  const {q:psi,qdot:psiDot}=localPitch(rows,time,'heading');
  const c=Math.cos(bank),s=Math.sin(bank),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const p=lateral?phi-psi*sp:0;
  const q=lateral?theta*c+psi*cp*s:theta;
  const r=lateral?psi*cp*c-theta*s:0;
  const qdot=lateral?thetaDot*c-phi*theta*s+(psiDot*cp-psi*sp*theta)*s+psi*cp*c*phi:thetaDot;
  const up=air ? .569:-.30,forward=air ? .13:.42;
  // Subtract (angular acceleration cross offset) and centripetal terms.
  const normal=avg(air?'airAz':'az')+normalBias-forward*(qdot-p*r)+up*(p*p+q*q);
  return {pitch,p,q,r,qdot,bank:lateral?bank:0,normal,axial:avg('speed')+.571*q+pitotBias,
    beta:lateral?avg('aos')*rad:0, height:avg('height')+.45, vane:avg('vane')};
}

// Solve the observed normal load again at each test point. A direct
// change in tail lift is partly cancelled by a change in wing incidence.
export function torqueAt(obs,{custom=false,hip=.1,tailWind=0,tailIncidence=0,tipRate=0,
  pitchGain=1,wakeOffset=0,wake,tip=.753}={}) {
  const profile=custom?aircraftProfile('custom',{tailIncidence}):base;
  const flow=aircraftDynamics(profile.trainer??profile.design,launch,
    {weather:'calm',freezePilot:true,releaseExperiment:{tailUpdraftAt:()=>tailWind}});
  const {pitch,p,q,r,qdot,bank,normal,axial,beta,height}=obs;
  const state={...releaseState(launch,true,false,profile),pitch,p,q,r,bank,height,bodyShift:hip,
    leftTip:tip,rightTip:tip,leftTipRate:tipRate,rightTipRate:tipRate};
  const c=Math.cos(bank),s=Math.sin(bank),cp=Math.cos(pitch),sp=Math.sin(pitch);
  function evaluate(alpha) {
    const down=axial*Math.tan(alpha),side=axial*Math.tan(beta);
    const vertical=c*down+s*side;
    state.v=c*side-s*down;
    state.u=cp*axial+sp*vertical;
    state.w=sp*axial-cp*vertical;
    const loads=flow.loadsAt(state,0);
    const force=flow.longitudinal(state,0,loads);
    const tailRate=q*pitchGain;
    const angle=custom?{downwash:wake??(force.induced+wakeOffset)}:{};
    const moving=flow.longitudinal({...state,...angle,q:tailRate},0,loads);
    return {loads,moving,angle};
  }
  const N=profile.mass*normal;
  let lo=-6*rad,hi=5*rad;
  if(evaluate(lo).moving.upwardNormal>N || evaluate(hi).moving.upwardNormal<N) return null;
  for(let i=0;i<35;i++) {
    const mid=(lo+hi)/2;
    if(evaluate(mid).moving.upwardNormal<N) lo=mid;
    else hi=mid;
  }
  const alpha=(lo+hi)/2;
  const {loads,moving,angle}=evaluate(alpha);
  if(custom ? loads.stallExcess>0 : loads.wingAngle*profile.wingLiftSlopePerDegree/rad>=profile.maxLiftCoefficient) return null;
  assert.ok(Math.abs(loads.air.alpha-alpha)<1e-9);
  assert.ok(Math.abs(loads.air.axialSpeed-axial)<1e-9);
  const still=flow.longitudinal({...state,...angle,q:0},0,loads);
  const I=custom?pilotInertia(profile,hip):{pitch:profile.pitchInertia,yaw:profile.yawInertia};
  const angular=I.pitch*qdot, coupling=(I.yaw-profile.rollInertia)*p*r;
  const cg=N*cgShiftFromBody(hip,profile);
  const staticMoment=still.moment-cg, rateMoment=moving.moment-still.moment;
  const tipTarget=.5*(loads.structure.leftTip+loads.structure.rightTip);
  const acceleration=.5*(loads.structure.leftTipAcceleration+loads.structure.rightTipAcceleration);
  return {tipTarget,acceleration,alpha:alpha/rad,vane:obs.vane,N,q:q/rad,qdot:qdot/rad,angular,coupling,
    staticMoment,rateMoment,cg,deficit:angular-coupling-moving.moment,induced:moving.induced};
}

export function auditMoment(records,time=5.65) {
  const obs=measurement(records,time);
  const legacy=localBalance(records,time);
  const planar=torqueAt(measurement(records,time,{lateral:false}),{tip:0});
  assert.ok(Math.abs(legacy.missing-planar.cg-planar.deficit)<1e-6);
  const stock=torqueAt(obs,{tip:0});
  const current=torqueAt(obs,{custom:true});
  const table={};
  for(const [id,options] of Object.entries({base:{},air:{air:true},narrow:{width:.30},wide:{width:.60},
    pitotLow:{pitotBias:-.3},pitotHigh:{pitotBias:.3},lowG:{normalBias:-.3},highG:{normalBias:.3}})) {
    const m=measurement(records,time,options);
    table[id]=[torqueAt(m,{tip:0})?.deficit,torqueAt(m,{custom:true})?.deficit];
  }
  const threshold={};
  for(const [key,a,b] of [['pitchGain',.1,1.5],['tailWind',-1,1],['tailIncidence',-4,4],
    ['tipRate',-3,3],['wakeOffset',-.08,.08]]) {
    let lo=a,hi=b;
    const at=v=>torqueAt(obs,{custom:true,[key]:v})?.deficit;
    const positive=at(a)>0;
    if(!(at(a)*at(b)<=0)) continue;
    for(let i=0;i<24;i++){
      const mid=(lo+hi)/2;
      if((at(mid)>0)===positive) lo=mid;
      else hi=mid;
    }
    threshold[key]=key==='tailIncidence' ? [lo,hi].map(v=>+v.toFixed(2)).sort((l,r)=>Math.abs(at(l))-Math.abs(at(r)))[0] : (lo+hi)/2;
  }
  const history=[];
  for(let t=4.4;t<=7.41;t+=.25) {
    const m=measurement(records,t);
    const at=extra=>torqueAt(m,{custom:true,...extra});
    const v=at({});
    history.push({t:t-3.9,front:at({hip:-.1})?.deficit,aft:v?.deficit,alpha:v?.alpha,vane:m.vane,
      rateFit:at({pitchGain:threshold.pitchGain})?.deficit,angleFit:at({tailIncidence:threshold.tailIncidence})?.deficit});
  }
  const legacyCross=legacy.missing-legacy.normal*base.mass*cgShiftFromBody(.1,aircraftProfile('custom'));
  // Isolate the extra 4 kg at 100 mm, with other terms held fixed.
  const payloadOnly=stock.deficit-stock.N*(.052-.048);
  return {legacyCross,payloadOnly,planar,stock,current,table,threshold,history};
}

// Reconstruct the symmetric spar mode and two wake cells from a sequence
// of inferred loads. First 0.45 s excluded so the IMU windows avoid deck
// reactions. Constant hip at the aft stop is an envelope, not a pilot fit.
export function dynamicBalance(rows,{start=4.4,end=5.65,hz=120,tipOffset=0,rate0=0,
  wake0,hip=.1,width=.45}={}) {
  const profile=aircraftProfile('custom');
  const arm=profile.tailArm+profile.wingMomentArmChords*profile.chord;
  const measure=t=>measurement(rows,t,{width});
  const first=torqueAt(measure(start),{custom:true,hip});
  let s={tip:first.tipTarget+tipOffset,tipRate:rate0,near:wake0??first.induced,wake:wake0??first.induced};
  function rate(state,t) {
    const m=measure(t), a=torqueAt(m,{...state,custom:true,hip});
    if(!a) throw Error('Outside attached-flow branch at '+t);
    const k=2*m.axial/arm;
    return {tip:state.tipRate,tipRate:a.acceleration,near:k*(a.induced-state.near),wake:k*(state.near-state.wake)};
  }
  const add=(s,r,dt)=>({tip:s.tip+dt*r.tip,tipRate:s.tipRate+dt*r.tipRate,near:s.near+dt*r.near,wake:s.wake+dt*r.wake});
  const n=Math.round((end-start)*hz),dt=(end-start)/n;
  for(let i=0;i<n;i++){
    const t=start+i*dt,mid=add(s,rate(s,t),dt/2);
    s=add(s,rate(mid,t+dt/2),dt);
  }
  const obs=measure(end);
  const at=opts=>torqueAt(obs,{custom:true,hip,...opts}).deficit;
  return {...s,steady:at({}),wakeOnly:at({wake:s.wake}),bendOnly:at({tipRate:s.tipRate}),both:at(s)};
}
