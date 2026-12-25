import { aircraftDynamics, releaseState, CG_HEIGHT } from '../src/domain/aircraft-dynamics.js';
import { advanceState, launchProfile, STEPS_PER_SECOND } from '../src/domain/flight.js';
import { trainerLaunch } from '../src/domain/trainer-launch.js';
import { pilotInertia, referenceTiming, weightShiftRate, TATSUMI_PULLUP } from '../src/domain/pilot-shift.js';
import { readFlightInstruments } from '../src/domain/flight-instruments.js';
import { glideEquilibrium, longitudinalMatrix } from '../src/domain/trainer-stability.js';
import { trainerTrim } from '../src/domain/trainer-trim.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

// Isolate the pitch moment produced by the tail's q × arm contribution.
// Hold wing loads, wind, downwash, angle and local dynamic state fixed.
// The sensitivity test scales this torque alone; not a new aerodynamic model.
function derivative(flow,p,s,t,input,loads,{gain=1,feedback=false,dragScale=1}) {
  const rate=flow.rates(s,t,input,0,loads);
  if (gain!==1) {
    const moving=flow.longitudinal(s,t,loads);
    const still=flow.longitudinal({...s,q:0},t,loads);
    rate.q+=(gain-1)*(moving.moment-still.moment)/pilotInertia(p,s.bodyShift,0,s.boardingTime).pitch;
  }
  if (dragScale!==1) {
    // Extra drag through CG, along the relative airflow.
    const k=(dragScale-1)*flow.longitudinal(s,t,loads).drag/(p.mass*loads.air.speed);
    rate.u-=k*loads.air.airU;
    rate.v-=k*(s.v+loads.air.crosswind);
    rate.w-=k*loads.air.airW;
  }
  if(feedback && t>=TATSUMI_PULLUP.resumeTrimAt) {
    // Replay only the CG feedback of the calibrated pilot, never its course.
    const previous=pilotInertia(p,s.bodyShift,rate.bodyShift);
    rate.bodyShift=weightShiftRate(s,t,loads.air.speed,0,Math.max(0,s.height-CG_HEIGHT),
      {...referenceTiming,pilot:true,referenceControl:true});
    const change=pilotInertia(p,s.bodyShift,rate.bodyShift).rate-previous.rate;
    rate.q-=change*s.q/previous.pitch;
    rate.r-=change*s.r/previous.yaw;
  }
  return rate;
}

export function observe(s) {
  const meter=readFlightInstruments(s);
  return {t:s.t,pitch:s.pitch/rad,speed:meter.airspeed,height:meter.altitude,
    range:meter.ultrasonicRange,rate:(s.pitchRate*Math.cos(s.bank)-s.yawRate*Math.sin(s.bank))/rad,shift:s.bodyShift*1000};
}

export function response(profile,options={}) {
  const {weather='reference',pull=false,attitude={},initial,centre=false,seconds=16,hz=STEPS_PER_SECOND}=options;
  const base=launchProfile(1,0,0,profile.deckClearance,profile.mass);
  const launch=trainerLaunch(profile,base,{weather});
  const flow=aircraftDynamics(profile.trainer,launch,{weather,wind:true,pilot:true,...referenceTiming});
  let state=releaseState(launch,true,true,profile,attitude);
  if(centre) state.bodyShift=0;
  Object.assign(state,initial);
  const result=[],dt=1/hz;
  if(options.snapshot) {
    const loads=flow.loadsAt(state,0);
    const torque=s=>flow.longitudinal(s,0,loads).moment;
    options.snapshot({u:state.u,w:state.w,q:state.q/rad,body:state.bodyShift,
      moment:torque(state),cgTerm:torque(state)-torque({...state,bodyShift:0}),
      tailRateTerm:torque(state)-torque({...state,q:0})});
  }
  const trim=trainerTrim(profile);
  const trimW=-trim.speed/Math.hypot(1,trim.glideRatio);
  for(let i=0;i<=seconds*hz;i++) {
    const t=i/hz,s=state,loads=flow.loadsAt(s,t);
    if(i%(hz/20)===0) {
      if(options.project && s.height+options.project(s.pitch,s.bank,0,0,{
        leftTip:s.leftTip,rightTip:s.rightTip,leftTwist:loads.structure.leftTwist,rightTwist:loads.structure.rightTwist
      }).bottom<=0) throw Error('Diagnostic window extends past contact');
      const {headwind,updraft,speed}=loads.air;
      result.push(observe({...s,t,speed,headwind,updraft,groundSpeed:Math.hypot(s.u,s.v),
        track:s.heading+Math.atan2(s.v,s.u),verticalSpeed:s.w,pitchRate:s.q,yawRate:s.r}));
    }
    if(i===seconds*hz) break;
    let command=Number(pull && t>=TATSUMI_PULLUP.holdUntil && t<TATSUMI_PULLUP.easeAt);
    if(options.vertical && t>=TATSUMI_PULLUP.resumeTrimAt) {
      // A bounded stick input through the ordinary manual path. No speed target.
      command=Math.min(options.vertical,Math.max(-options.vertical,trimW-s.w));
    }
    const mid=advanceState(s,derivative(flow,profile,s,t,command,loads,options),dt/2,0);
    const tm=t+dt/2;
    state=advanceState(s,derivative(flow,profile,mid,tm,command,flow.loadsAt(mid,tm),options),dt,0);
  }
  return result;
}

export function linearize(profile,{gain=1,epsilon=1e-5}={}) {
  const eq=glideEquilibrium(profile,trainerTrim(profile));
  const matrix=longitudinalMatrix(eq,epsilon,(s,loads)=>derivative(eq.flow,profile,s,0,0,loads,{gain}));
  return {...matrix,torqueSlope:matrix.columns[3][3]*pilotInertia(profile,eq.s.bodyShift).pitch};
}

// Independent time-domain check. Hold the pilot still at the trimmed CG
// and perturb horizontal velocity, without imposing a modal shape.
export function pulse(profile,offset=.001,seconds=45) {
  const {s,flow}=glideEquilibrium(profile,trainerTrim(profile));
  let state={...s,u:s.u+offset,height:150};
  const dt=1/STEPS_PER_SECOND, peaks=[];
  function rates(pose,t) {
    const loads=flow.loadsAt(pose,t);
    if (loads.stallExcess>=0) throw Error('Pulse crossed CLmax');
    loads.groundFactor=1;
    const r=flow.rates(pose,t,0,0,loads);
    r.bodyShift=0;
    return r;
  }
  let prev;
  for(let i=0;i<seconds*STEPS_PER_SECOND;i++) {
    const t=i*dt;
    const mid=advanceState(state,rates(state,t),dt/2,0);
    const next=advanceState(state,rates(mid,t+dt/2),dt,0);
    if(t>2 && prev.u<state.u && next.u<=state.u) peaks.push({t,amplitude:state.u-s.u});
    prev=state;
    state=next;
  }
  const first=peaks[0],last=peaks.at(-1);
  const elapsed=last.t-first.t;
  return {period:elapsed/(peaks.length-1),growth:Math.log(last.amplitude/first.amplitude)/elapsed};
}
