// Steady straight glide, hands neutral, no ground effect. At a given speed
// find a restoring zero of pitch moment, then balance weight against the
// resultant force. Reject post-stall equilibria and unbracketed roots.
import { trainerGlideCurve, bestGlide } from '../src/domain/trainer-trim.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { designLoads, trainerStaticProbe } from '../src/domain/aircraft-dynamics.js';
import { GRAVITY, RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

function trim(profile) {
  const probe = trainerStaticProbe(profile);
  const weight = profile.mass * GRAVITY;
  let speed = profile.cruiseSpeed;
  for (let i=0; i<20; i++) {
    let lo=-6*rad, hi=12*rad;
    if (probe(speed,lo).moment<=0 || probe(speed,hi).moment>=0) return;
    for(let j=0; j<32; j++) {
      const mid = (lo+hi)/2;
      if(probe(speed,mid).moment>0) lo=mid;
      else hi=mid;
    }
    const {lift,drag,moment,stallExcess} = probe(speed,hi);
    const force = Math.hypot(lift,drag);
    if (Math.abs(weight-force)<1e-5 && Math.abs(moment)<1e-5) {
      if (stallExcess>=0 || lift<=0 || drag<=0) return;
      return { speed:speed.toFixed(2), alpha:(hi/rad).toFixed(2),
        stallMargin:(-stallExcess/rad).toFixed(2), LD:(lift/drag).toFixed(1) };
    }
    speed *= Math.sqrt(weight/force);
  }
}

console.table([80,50,20,0,-20,-40,-50,-60,-70,-80].map(mount=>{
  const p=aircraftProfile('custom',{mount});
  const {cgPercent,npPercent,margin}=designLoads(p);
  return {mount, cg:cgPercent.toFixed(2), np:npPercent.toFixed(2), margin:margin.toFixed(2),
    ...(trim(p) ?? {speed:'—'})};
}));

// Repeat the editor's speed scan, varying the pilot or span independently.
console.table([{}, {pilot:70}, {pilot:85}, {span:22}, {span:28}].map(design=>{
  const profile=aircraftProfile('custom',design);
  const {wingLoading,stallSpeed}=designLoads(profile);
  const best=bestGlide(trainerGlideCurve(profile));
  return {pilot:profile.trainer.pilot,span:profile.trainer.span,kgM2:wingLoading.toFixed(2),
    stall:stallSpeed.toFixed(2),speed:best?.speed,tailDeg:best?.incidence,LD:best?.glideRatio.toFixed(1)};
}));
