// Independent local moment balance. No trajectory or body path from the fit.
// Body normal is positive up. Neglect lateral coupling and spar velocity.
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { aircraftDynamics,releaseState } from '../src/domain/aircraft-dynamics.js';
import { launchProfile } from '../src/domain/flight.js';
import { bodyShiftFromCg } from '../src/domain/pilot-shift.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

const p=aircraftProfile();
const launch=launchProfile();
const flow=aircraftDynamics(p.design,launch,{weather:'calm'});
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;

// Fit a quadratic on actual timestamps, centred on the requested time.
export function localPitch(rows,time,key) {
  const x=rows.map(r=>r.time-time),y=rows.map(r=>r[key]);
  const xx=x.map(v=>v*v);
  const cov=(a,b)=>mean(a.map((v,i)=>v*b[i]))-mean(a)*mean(b);
  const a=cov(x,x), b=cov(x,xx), c=cov(xx,xx), d=cov(x,y), e=cov(xx,y);
  const det=a*c-b*b;
  if(!(det>0)) throw Error('Insufficient IMU samples');
  const slope=(d*c-b*e)/det, curve=(a*e-b*d)/det;
  return {pitch:(mean(y)-slope*mean(x)-curve*mean(xx))*rad,q:slope*rad,qdot:2*curve*rad};
}

// Approximate board locations from flight-instruments.js. The accelerometers
// near 1 g while standing are treated as specific force, not inertial climb.
export function localBalance(records,time,{width=.45,air=false,bias=0,pitotBias=0,tailGain=1}={}) {
  const rows=records.filter(r=>Math.abs(r.time-time)<=width);
  const {pitch,q,qdot}=localPitch(rows,time,air?'air':'main');
  const up=air ? .569 : -.30,forward=air ? .13 : .42;
  const normal=mean(rows.map(r=>air?r.airAz:r.az))+bias-forward*qdot+up*q*q;
  const pitot=mean(rows.map(r=>r.speed))+pitotBias;
  const axial=pitot+.571*q;
  const s=releaseState(launch,true,false);
  Object.assign(s,{pitch,q,height:mean(rows.map(r=>r.height))+.45});
  const at=alpha=>{
    const speed=axial/Math.cos(alpha);
    s.u=speed*Math.cos(pitch-alpha);
    s.w=speed*Math.sin(pitch-alpha);
    return flow.longitudinal(s,0,flow.loadsAt(s,0));
  };
  // First attached-flow solution only. Do not extrapolate through CLmax.
  at(0);
  const baseAngle=flow.loadsAt(s,0).wingAngle;
  let lo=-6*rad,hi=p.maxLiftCoefficient/(p.wingLiftSlopePerDegree/rad)-baseAngle;
  const required=p.mass*normal;
  if (at(lo).upwardNormal>required || at(hi).upwardNormal<required) return {normal,shift:null};
  for(let i=0;i<34;i++) {
    const mid=(lo+hi)/2;
    if(at(mid).upwardNormal<required) lo=mid;
    else hi=mid;
  }
  const alpha=(lo+hi)/2, {moment,upwardNormal}=at(alpha);
  const loads=flow.loadsAt(s,0);
  const tailTerm=moment-flow.longitudinal({...s,q:0},0,loads).moment;
  const missing=p.pitchInertia*qdot-moment-(tailGain-1)*tailTerm;
  const shift=1000*bodyShiftFromCg(missing/upwardNormal);
  return {normal,shift,alpha:alpha/rad,missing,tailTerm};
}
