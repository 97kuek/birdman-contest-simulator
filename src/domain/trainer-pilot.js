// Sagittal plane, metres aft/up from the grip. Approximate joint centres
// digitised from TORICA's two posture sketches, not motion capture.
// See docs/trainer-pilot.md for the scale, assumptions and sensitivity.
import { clamp } from './simulation.js';

const length = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const grip=[0,0], hip=[.613,.009], shoulder=[.122,.178], elbow=[.306,-.054];
const knee=[.999,.030], ankle=[1.389,.086];
const trunk=length(shoulder,hip), upper=length(shoulder,elbow), fore=length(elbow,grip);
const thigh=length(hip,knee), shin=length(knee,ankle);
export const hipLimit=.10;
const floorKnee=-.045;
const horizontal=(l,h)=>Math.sqrt(l*l-h*h);
const slackForward=horizontal(thigh+shin,ankle[1]-hip[1])-(ankle[0]-hip[0]);
const slackAft=ankle[0]-hip[0]-horizontal(thigh,hip[1]-floorKnee)-horizontal(shin,ankle[1]-floorKnee);

// Dempster/Winter mass fraction and proximal COM. Paired limbs share x.
// Sum both raw moments before translating to the loaded aircraft CG.
function moments(head,shoulder,elbow,hip,knee,ankle,toe) {
  let x=0, xx=0;
  function part(m,a,b=a,f=0) {
    const z=a[0]+f*(b[0]-a[0]);
    x+=m*z;
    xx+=m*z*z;
  }
  part(.081,head);
  part(.497,hip,shoulder,.5);
  part(.056,shoulder,elbow,.436);
  part(.032,elbow,grip,.430);
  part(.012,grip);
  part(.200,hip,knee,.433);
  part(.093,knee,ankle,.433);
  part(.029,ankle,toe,.5);
  return {x,xx};
}

function joint(a,b,l,r,side) {
  const d=length(a,b), u=(b[0]-a[0])/d, v=(b[1]-a[1])/d;
  const p=(d*d+l*l-r*r)/(2*d), h=side*Math.sqrt(Math.max(0,l*l-p*p));
  return [a[0]+u*p-v*h,a[1]+v*p+u*h];
}

// The support may slide, but the leg cannot stretch or pass through the
// bottom of the pod. The elbow rests on its pad when drawing aft.
export function pronePose(request,footTravel=hipLimit) {
  const travel=clamp(request,-footTravel-slackForward,footTravel+slackAft);
  const slip=clamp(0,travel-slackAft,travel+slackForward);
  const h=[hip[0]+travel,hip[1]], a=[ankle[0]+slip,ankle[1]];
  const k=joint(h,a,thigh,shin,-1);
  let s=[shoulder[0]+travel,shoulder[1]];
  let e=joint(grip,s,fore,upper,-1);
  if(e[1]<elbow[1]) {
    e=elbow;
    s=joint(e,h,upper,trunk,1);
  }
  const head=[s[0]-.149,s[1]+.051], toe=[a[0]+.048,a[1]-.17];
  return {travel,slip,hip:h,shoulder:s,elbow:e,knee:k,ankle:a,head,...moments(head,s,e,h,k,a,toe)};
}

const neutral=pronePose(0);
// Average the two running legs AFTER taking second moments.
const runner=(x,foot)=>moments([.253,.33],[.396,.217],[.297,0],[.759,-.115],
  [x,-.476],[foot,-.785],[foot-.149,-.83]);
const left=runner(.565,.785), right=runner(.99,1.235);
const relative=({x,xx})=>({dx:x-neutral.x,dxx:xx-neutral.xx-2*neutral.x*(x-neutral.x)});
const run=relative({x:(left.x+right.x)/2,xx:(left.xx+right.xx)/2});
export const hipFromPilot=hip[0]-neutral.x;
export const runningHipOffset=.759-hip[0];

// At toe-off the torso is on the pad, but the legs still hang below
// the hip. Preserve their running x offsets relative to that joint.
function toeOff(x,foot) {
  const leg=z=>[z-runningHipOffset,0];
  return moments(neutral.head,shoulder,elbow,hip,leg(x),leg(foot),leg(foot-.149));
}
const l=toeOff(.565,.785),r=toeOff(.99,1.235);
const hanging=relative({x:(l.x+r.x)/2,xx:(l.xx+r.xx)/2});

// Cache at 0.5 mm intervals. Continue the end slope only for static trim
// diagnostics outside the stops. Manual inputs stay inside the table.
const n=200, step=hipLimit/n;
const table=Array.from({length:2*n+1},(_,i)=>relative(pronePose((i-n)*step)));
export function pilotMoments(travel,time) {
  const pos=n+travel/step, i=clamp(Math.floor(pos),0,2*n-1);
  const a=table[i], b=table[i+1];
  const dx=a.dx+(b.dx-a.dx)*(pos-i), dxx=a.dxx+(b.dxx-a.dxx)*(pos-i);
  if(time===undefined || time>=boardingEnd) return {dx,dxx};
  const legs=boardingLegs(time), torso=torsoFraction(time);
  return {
    dx: dx + legs*hanging.dx + torso*(run.dx-hanging.dx-dx),
    dxx: dxx + legs*(hanging.dxx+2*travel*hanging.dx) + torso*(run.dxx-hanging.dxx-dxx),
  };
}
export function travelForPilotShift(dx) {
  let lo=0,hi=table.length-1;
  while(hi-lo>1) {
    const mid=(lo+hi)>>>1;
    if(table[mid].dx<dx) lo=mid;
    else hi=mid;
  }
  return step*(lo-n+(dx-table[lo].dx)/(table[hi].dx-table[lo].dx));
}

export function runningFraction(seconds) {
  const f=clamp((seconds+.14)/.32,0,1);
  return 1-f*f*(3-2*f);
}
// Seconds relative to the pod crossing the edge. The support transfer,
// leg momentum and rendered pose must all use the same final stride.
export const toeOffTime=-.28;
const transferTime=.12;
export const boardingEnd=.06;
export function torsoFraction(seconds) {
  const f=clamp(1+(seconds-toeOffTime)/transferTime,0,1);
  return 1-f*f*(3-2*f);
}

// Relative angular momentum of the paired legs. Interpolate the segment
// centres from the end of the last stride to prone, with the hip on the pad.
// Coordinates are aft and up, hence H_pitch = y*dz/dt - z*dy/dt.
// With straight COM paths the quadratic terms about the moving CG cancel.
function legSweep() {
  const average=(a,b,f)=>a+(b-a)*f;
  const kneeX=(.565+.99)/2-runningHipOffset, ankleX=(.785+1.235)/2-runningHipOffset;
  const down=[hip,[kneeX,-.31],[ankleX,-.49],[ankleX-.149,-.55]];
  const raised=[hip,knee,ankle,[ankle[0]+.048,ankle[1]-.17]];
  let cross=0,dy=0,yy=0,vy=0;
  for(const [i,m,f] of [[0,.200,.433],[1,.093,.433],[2,.029,.5]]) {
    const point=(pose,j)=>average(pose[i][j],pose[i+1][j],f);
    const x=point(raised,0)-neutral.x, y=point(raised,1)-.24;
    const sx=point(raised,0)-point(down,0), sy=point(raised,1)-point(down,1);
    cross+=m*(y*sx-x*sy);
    dy+=m*sy;
    yy+=m*sy*sy;
    vy+=m*y*sy;
  }
  return {cross,dy,yy,vy};
}
const sweep=legSweep();
// Stagger the airborne leg and the final stance leg by about one step.
// Quintic progress has zero angular velocity and acceleration at both ends.
export const firstSwing=-.45;
function swing(time,side) {
  const start=side<0?firstSwing:toeOffTime, duration=side<0?.40:boardingEnd-toeOffTime;
  const u=clamp((time-start)/duration,0,1);
  return {remaining:1-u**3*(10-15*u+6*u*u), speed:30*(u*(1-u))**2/duration,
    accel:60*u*(1-u)*(1-2*u)/duration**2};
}
export function boardingLegs(time,side=0) {
  if(time<=firstSwing) return 1;
  if(time>=boardingEnd) return 0;
  if(side) return swing(time,side).remaining;
  return .5*(swing(time,-1).remaining+swing(time,1).remaining);
}
export function boardingReaction(profile,time) {
  if(!(time>firstSwing && time<boardingEnd)) return {momentum:0,rate:0};
  const a=swing(time,-1),b=swing(time,1);
  const factor=.5*profile.trainer.pilot*(sweep.cross-(profile.pilotStation-profile.cg)*sweep.dy);
  return {momentum:factor*(a.speed+b.speed),rate:factor*(a.accel+b.accel)};
}
export function legInertia(profile,time) {
  if(time===undefined || time>=boardingEnd) return 0;
  const a=boardingLegs(time,-1),b=boardingLegs(time,1),mass=profile.trainer.pilot;
  return mass*(.5*sweep.yy*(a*a+b*b)-sweep.vy*(a+b))
    -(mass*sweep.dy*.5*(a+b))**2/profile.mass;
}
