import { hipFromPilot, runningHipOffset, torsoFraction } from './trainer-pilot.js';
import { aircraftDynamics, CG_HEIGHT, releaseState } from './aircraft-dynamics.js';
import { flightDensity } from './atmosphere.js';
import { trainerReferenceWind } from './weather.js';
import { lakeWaves } from './lake-waves.js';
import { RAMP_LENGTH } from './launch.js';
import { braking, deckRun, stoppingLimit } from './launch-crew.js';
import { clamp, interpolate, STEPS_PER_SECOND } from './simulation.js';
import { cgShiftFromBody, pilotInertia } from './pilot-shift.js';
import { GRAVITY, RADIANS_PER_DEGREE as rad } from './units.js';
import { sparZ, trainerSettings, wingSection, wingRise } from './trainer.js';
import { wingBendShape } from './wing-structure.js';

import { handContact, legForce, runnerDefaults, sharedAcceleration } from './runner-force.js';

const step = 1/STEPS_PER_SECOND;
const smooth = x => {
  const f=clamp(x,0,1);
  return f*f*(3-2*f);
};

// The runners grip the aft portion of the wing, not its aerodynamic centre.
// Distances are measured from the neutral loaded CG, positive aft/right/up.
export function trainerCrew(p,base,{station=3.12, grip=.91, leftEarly=0, rightEarly=0}={}) {
  const c=Math.cos(base.heading), s=Math.sin(base.heading);
  const lateral=station-1.65*Math.abs(s), f=2*lateral/p.trainer.span;
  const {dy,dz}=wingSection(p.trainer,f,grip,-2*Math.sqrt(grip*(1-grip)));
  const aft=sparZ(f)+dz+p.wingAft;
  const y=p.wingHeight+wingRise(p.trainer,lateral)+dy;
  const bend=wingBendShape('ryukai',f);
  function runner(side,z,up,early) {
    const x=side?side*lateral:.29, behind=z+(side ? .57 : .47);
    const startX=c*x-s*behind, startZ=deckRun+s*x+c*behind;
    const limit=stoppingLimit(base,startX,startZ)-early;
    return {side,x,behind,startX,startZ,limit,z,up:up-CG_HEIGHT,bend:side?bend:0};
  }
  return [runner(-1,aft,y,leftEarly),runner(0,1.32-p.cg,.39,0),runner(1,aft,y,rightEarly)];
}

function frameAt(samples,key,value) {
  let lo=0, hi=samples.length-1;
  if(value<=samples[lo][key]) return samples[lo];
  if(value>=samples[hi][key]) return samples[hi];
  while(hi-lo>1) {
    const mid=(lo+hi)>>>1;
    if(samples[mid][key]<value) lo=mid;
    else hi=mid;
  }
  const a=samples[lo], b=samples[hi];
  return interpolate(a,b,(value-a[key])/(b[key]-a[key]));
}

const coordinates=['travel','footArm','u','height','w','pitch','q','bank','p','leftTip','rightTip','leftTipRate','rightTipRate','nearWake','downwash'];
function advance(s,d,dt) {
  const next={...s,t:s.t+dt};
  for(const key of coordinates) next[key]+=dt*d[key];
  return next;
}

// Integrate from rest. Heading is held on the running lane; pitch, roll,
// vertical motion and the two elastic modes are free to respond to forces.
export function trainerLaunch(profile,base,options={}) {
  const {weather='reference',gustOffset=0,pilot=true,wind=true,rigidWing=false,handling,
    trialWind=weather==='reference'?trainerReferenceWind:null,
    waveFlow=lakeWaves(weather,gustOffset)?.airAt}=options;
  const {mass}=profile;
  const runner={...runnerDefaults,...handling?.runner};
  const crew=trainerCrew(profile,base,handling);
  const dynamics=aircraftDynamics(profile.trainer,base,{weather,trialWind,gustOffset,waveFlow,wind,pilot,rigidWing,freezePilot:true});
  const initial=releaseState(base,false,pilot,profile);
  const horizontal=Math.hypot(base.forwardStep,base.rightStep);
  const slope=base.dropStep/horizontal;
  const runningPitch=.75*rad; // Mean launch stance, main IMU before the first stride.
  const density=flightDensity(weather,gustOffset,profile.airDensity);
  const level=travel=>base.edgeHeight+(RAMP_LENGTH-travel)*base.dropStep;
  const start={...initial,nearWake:0,downwash:0,t:0,travel:0,u:0,w:0,pitch:runningPitch,q:0,
    height:level(0)+profile.deckClearance+CG_HEIGHT};
  const gripTime=handling?.fade ?? .15;
  // Begin unloading before braking. No hand force after either the stopping
  // limit or the requested push distance. Early offsets are for sensitivity tests.
  function remaining(r,s) {
    const v=s.u/horizontal;
    return Math.min(base.pushed-s.travel,r.limit-s.travel-v*v/(2*braking));
  }
  // Sample the supported weight before the final stride. If most of
  // the runner's weight is still on the deck, keep the foot planted
  // up to one more step. Freeze that choice before either leg swings.
  let strideDelay=0;
  function forces(s,duration) {
    const time=s.t-duration, v=s.u/horizontal;
    s.boardingTime=time-strideDelay;
    const running=torsoFraction(s.boardingTime);
    const shift=cgShiftFromBody(s.bodyShift,profile,s.boardingTime);
    const inertia=pilotInertia(profile,s.bodyShift,0,s.boardingTime).pitch;
    const ahead=RAMP_LENGTH-s.travel;
    s.forward=-ahead*base.forwardStep;
    s.right=-ahead*base.rightStep;
    const cp=Math.cos(s.pitch),sp=Math.sin(s.pitch), cb=Math.cos(s.bank), sb=Math.sin(s.bank);
    // The foot can only carry load until its own recovery starts.
    // Use the integrated time to edge, not distance / current speed.
    const foot=running;
    const support={station:crew[2].x,left:0,right:0};
    const loads=dynamics.loadsAt(s,time);
    const air=dynamics.rates(s,time,0,0,loads);
    const clearance=s.height-level(s.travel);
    const alongRate=s.w+s.u*slope;
    // A push tangent to the deck cancels from the normal constraint.
    const target=-slope*air.u - 28*alongRate
      - 196*(clearance-profile.deckClearance-CG_HEIGHT);
    const legs=legForce(runner.mass,v,s.t,base.push,runner);
    const relative=v+horizontal*loads.air.headwind+base.dropStep*loads.air.updraft;
    const drag=.5*density*runner.dragArea*relative*Math.abs(relative);
    let supported=0;
    const hands=crew.map(r=>{
      const load=smooth(remaining(r,s)/(Math.max(1,v)*gripTime*(1+runner.forcePerKg/braking)));
      const lift=r.side ? .32*profile.wingMass*GRAVITY*load : 0;
      supported+=lift;
      return {...handContact(runner,r.side,load,lift,legs,drag,base.dropStep,horizontal),lift};
    });
    const normal=foot*Math.max(0,mass*(target-air.w)-supported)/(1+slope*slope);
    // Adding pilot weight does not grant extra leg strength in the editor.
    const pilotMass=Math.min(profile.trainer.pilot,trainerSettings.pilot.initial);
    const pilotLegs=legForce(pilotMass,v,s.t,base.push,runner);
    const drive=Math.min(runner.shoeFriction*normal,pilotLegs*horizontal*foot*smooth((base.pushed-s.travel)/.65));
    const free=(air.u+(drive+slope*normal)/mass)/horizontal;
    const pushes=sharedAcceleration(mass,free,hands);
    let thrust=0, up=0, pitchMoment=0, rollMoment=0;
    for(const [i,r] of crew.entries()) {
      const push=pushes[i]*horizontal;
      const lift=hands[i].lift-push*slope;
      const tip=r.side<0?s.leftTip:s.rightTip;
      const h=r.up+r.bend*tip;
      const high=h*cb-(r.side?r.x:0)*sb;
      const back=(r.z-shift)*cp+high*sp;
      thrust+=push;
      up+=lift;
      pitchMoment-=lift*back+push*(high*cp-(r.z-shift)*sp);
      if(r.side) {
        rollMoment-=lift*(r.x*cb+h*sb)*cp;
        support[r.side<0?'left':'right']=(lift*cp+push*sp)*cb;
      }
    }
    const pilotPush=drive+slope*normal;
    const reaction=normal-slope*drive;
    // A finite stance allows the pressure centre to move to balance the
    // acceleration and carried load. The available couple vanishes at toe-off.
    const hip=profile.pilotStation+hipFromPilot+running*runningHipOffset-profile.cg-shift;
    const balance=inertia*(100*(runningPitch-s.pitch)-17*s.q);
    const unbalanced=air.q*inertia+pitchMoment+pilotPush*clearance;
    const targetArm=clamp((unbalanced-balance)/Math.max(1,reaction),hip-.35,hip+.55);
    const footArm=clamp((targetArm-s.footArm)/.085,-2,2);
    const q=(unbalanced-reaction*s.footArm)/inertia;
    const rollControl=clamp(-profile.rollInertia*(12*s.bank+5*s.p),-.15*normal,.15*normal);
    const p=air.p+(rollMoment+rollControl)/profile.rollInertia;
    const u=air.u+(thrust+pilotPush)/mass, w=air.w+(up+reaction)/mass;
    support.normalAcceleration=((GRAVITY+w)*cp-u*sp)*cb;
    const structure=loads.structure && dynamics.rampLoads(s,time,support).structure;
    return { travel:v, u, nearWake:air.nearWake, downwash:air.downwash, height:s.w, w, pitch:s.q, q, bank:s.p, p,
      leftTip:s.leftTipRate,rightTip:s.rightTipRate,
      leftTipRate:structure?.leftTipAcceleration ?? 0,rightTipRate:structure?.rightTipAcceleration ?? 0,
      equilibrium:structure, leftTwist:structure?.leftTwist ?? 0,rightTwist:structure?.rightTwist ?? 0,
      leftSupport:support.left,rightSupport:support.right,normal,thrust,pushes,drive:drive/horizontal,footArm,targetArm };
  }
  function integrate(duration) {
    const frames=[];
    let s={...start,footArm:0};
    const rest=forces(s,duration);
    s.footArm=rest.targetArm;
    if(rest.equilibrium) {
      s.leftTip=rest.equilibrium.leftTip;
      s.rightTip=rest.equilibrium.rightTip;
    }
    for (;;) {
      const rate=forces(s,duration);
      const {leftTwist,rightTwist,leftSupport,rightSupport,normal,thrust,pushes,drive}=rate;
      frames.push({...s,speed:s.u/horizontal,leftTwist,rightTwist,leftSupport,rightSupport,normal,thrust,pushes,drive});
      if(s.travel>=RAMP_LENGTH) return frames;
      const mid=advance(s,rate,step/2);
      const next=advance(s,forces(mid,duration),step);
      if(next.t>12 || !(next.u>0)) throw new RangeError('Trainer failed to clear the deck.');
      if(next.travel>=RAMP_LENGTH) {
        s=interpolate(s,next,(RAMP_LENGTH-s.travel)/(next.travel-s.travel));
        s.travel=RAMP_LENGTH;
      } else s=next;
    }
  }
  // Wind and waves are indexed relative to edge passage in free flight.
  let duration=base.duration, samples;
  for(let pass=0;pass<10;pass++) {
    samples=integrate(duration);
    const error=samples.at(-1).t-duration;
    duration=samples.at(-1).t;
    const load=frameAt(samples,'t',duration-.50).normal/(profile.trainer.pilot*GRAVITY);
    const delay=.16*smooth((load-.6)/.25);
    if(Math.abs(error)<1e-9 && Math.abs(strideDelay-delay)<1e-9) break;
    if(pass<9) strideDelay=delay;
  }
  const rampSampleAt=t=>frameAt(samples,'t',t);
  for(const runner of crew) {
    let low=0, high=duration;
    for(let i=0;i<30;i++) {
      const t=(low+high)/2;
      if(remaining(runner,rampSampleAt(t))>0) low=t;
      else high=t;
    }
    const {travel,speed}=rampSampleAt(high);
    runner.handoff={at:high,travel,speed,duration:speed/braking};
  }
  const handoff=crew.map(r=>r.handoff).reduce((a,b)=>a.at>b.at?a:b);
  const edge=samples.at(-1);
  const releaseMotion=Object.fromEntries(coordinates.slice(2).map(key=>[key,edge[key]]));
  releaseMotion.boardingTime=edge.boardingTime;
  return {...base,trialWind,waveFlow,duration,crew,rampSampleAt,releaseMotion,speed:Math.hypot(edge.u,edge.w),
    pushed:handoff.travel,handoffTime:handoff.at,handoffSpeed:handoff.speed,timeAtTravel:x=>frameAt(samples,'travel',x).t};
}
