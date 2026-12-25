// Translation of the whole aircraft on the launch ramp. SI throughout.
// The two boards face opposite directions. Estimate accelerometer bias
// from the quiet part of the record before the running steps.
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { launchProfile, RAMP_LENGTH } from '../src/domain/launch.js';
import { aircraftDynamics } from '../src/domain/aircraft-dynamics.js';
import { trainerLaunch } from '../src/domain/trainer-launch.js';
import { readFlightInstruments } from '../src/domain/flight-instruments.js';
import { rampSample } from '../src/application/flight-session.js';
import { GRAVITY, RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';
import { localPitch } from './tatsumi-moment.js';

const plane=aircraftProfile('custom');
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const rms=a=>Math.sqrt(mean(a.map(x=>x*x)));
const horizontal=launchProfile().forwardStep;
const inRange=(rows,a,b)=>rows.filter(r=>r.time>=a && r.time<=b);
function interval(rows,a,b) {
  function at(t) {
    const i=rows.findIndex(r=>r.time>=t);
    if(i<0||t<rows[0].time) throw RangeError('Outside log');
    const y=rows[i];
    if(y.time===t) return y;
    const x=rows[i-1], f=(t-x.time)/(y.time-x.time);
    return Object.fromEntries(Object.keys(x).map(k=>[k,x[k]+(y[k]-x[k])*f]));
  }
  return [at(a),...rows.filter(r=>r.time>a&&r.time<b),at(b)];
}

// Trapezoidal integration with exact endpoint interpolation. Last sample
// timing is varied because the ultrasonic transition is not hardware sync.
export function runImu(rows,{start=.65,end=3.90,air=false,quietEnd=.55,deck=RAMP_LENGTH}={}) {
  const board=air?'air':'main',up=air ? .569:-.30,forward=air ? .13:.42;
  const acceleration=r=>(air?-r.airAy:r.ay)*Math.cos(r[board]*rad)-(air?r.airAz:r.az)*Math.sin(r[board]*rad);
  const bias=mean(inRange(rows,0,quietEnd).map(acceleration));
  const segment=interval(rows,start,end);
  let v=0,x=0,pitot=0;
  for(let i=1;i<segment.length;i++){
    const a=segment[i-1],b=segment[i],dt=b.time-a.time;
    const dv=dt*((acceleration(a)+acceleration(b))/2-bias);
    x+=dt*(v+dv/2);
    v+=dv;
    pitot+=dt*(a.pitot+b.pitot)/2;
  }
  const angle=localPitch(inRange(rows,end-.2,end+.2),end,board);
  const lever=pitch=>forward*Math.cos(pitch)-up*Math.sin(pitch);
  x-=lever(angle.pitch)-lever(segment[0][board]*rad);
  v+=angle.q*(forward*Math.sin(angle.pitch)+up*Math.cos(angle.pitch));
  const T=end-start;
  const correction=2*(deck*horizontal-x)/(T*T);
  return {bias,x,v,pitot,correction,constrained:v+correction*T};
}

// A work balance on CG translation. Contact work here is the integral
// of resultant force dotted with CG displacement (not metabolic work).
export function runModel(multiplier=1,weather='calm') {
  const base=launchProfile(multiplier,0,0,plane.deckClearance,plane.mass);
  const l=trainerLaunch(plane,base,{weather});
  const flow=aircraftDynamics(plane.trainer,l,{weather,waveFlow:l.waveFlow,wind:true,freezePilot:true});
  const end=l.rampSampleAt(l.duration);
  const sample=t=>rampSample(l,weather,Math.max(0,l.duration+t),0,plane);
  const speed=t=>readFlightInstruments(sample(t)).airspeed;
  const u=t=>sample(t).groundSpeed;
  const n=Math.ceil(l.duration*120),dt=l.duration/n;
  let aero=0,thrust=0;
  for(let i=0;i<n;i++) {
    const t=(i+.5)*dt,s=l.rampSampleAt(t);
    const forces=flow.rates(s,t-l.duration,0,0);
    aero+=plane.mass*dt*(forces.u*s.u+(forces.w+GRAVITY)*s.w);
    thrust+=s.thrust*dt;
  }
  const kinetic=.5*plane.mass*(end.u**2+end.w**2);
  const gravity=plane.mass*GRAVITY*(l.rampSampleAt(0).height-end.height);
  const hands=t=>l.rampSampleAt(t).pushes;
  const peak=crew=>Math.max(...Array.from({length:n+1},(_,i)=>hands(i*dt)[crew]));
  return {speed,u,forces:l.rampSampleAt,multiplier,weather,seconds:l.duration,ground:end.u,pitot:speed(0),q:end.q/rad,
    pitch:end.pitch/rad,wingPeak:peak(0),rearPeak:peak(1),
    kinetic,gravity,aero,contact:kinetic-gravity-aero,crewImpulse:thrust};
}

export function runComparison(rows,model,{start=.65,end=3.90}={}) {
  const samples=inRange(rows,start,end);
  const errors=samples.map(r=>r.pitot-model.speed(r.time-end));
  const offset=mean(errors);
  const early=samples.filter(r=>r.time<=end-.75);
  const late=samples.filter(r=>r.time>end-.75);
  const err=rows=>rms(rows.map(r=>r.pitot-model.speed(r.time-end)));
  return {...model,early:err(early),late:err(late),all:rms(errors),offset,centred:rms(errors.map(v=>v-offset))};
}

// Compare changes in velocity over broad windows rather than sampling
// the individual footfalls. Remove the initial horizontal bias.
export function runAcceleration(rows,models,start=.65,end=3.9) {
  return Array.from({length:5},(_,i)=>{
    const a=start+i*(end-start)/5,b=start+(i+1)*(end-start)/5;
    const board=air=>{
      const delta=t=>t===start?0:runImu(rows,{start,end:t,air}).v;
      return (delta(b)-delta(a))/(b-a);
    };
    return {a,b,main:board(false),air:board(true),...Object.fromEntries(models.map(m=>
      [m.weather+'-'+m.multiplier,(m.u(b-end)-m.u(a-end))/(b-a)]))};
  });
}
