import { glideEquilibrium, longitudinalMatrix, decays } from './trainer-stability.js';
import { trainerProfile, trainerSettings } from './trainer.js';
import { trainerStaticProbe } from './aircraft-dynamics.js';
import { bodyShiftFromCg, PILOT_SHIFT } from './pilot-shift.js';
import { GRAVITY, RADIANS_PER_DEGREE as rad } from './units.js';

// Estimate the pilot movement needed to trim at design airspeed, out of
// ground effect. Search only the attached-flow branch, never past CLmax.
export function trainerTrim(profile, speed=profile.trainer.designSpeed) {
  const probe = trainerStaticProbe(profile);
  const weight = profile.mass * GRAVITY;
  let low = -8 * rad, high = 15 * rad;
  for (let i = 0; i < 26; i++) {
    const alpha = (low + high) / 2;
    const { lift, drag, stallExcess } = probe(speed, alpha);
    if (stallExcess >= 0 || (lift > 0 && Math.hypot(lift, drag) >= weight)) high = alpha;
    else low = alpha;
  }
  const alpha = (low + high) / 2;
  const { lift, drag, stallExcess, moment, upwardNormal } = probe(speed, alpha);
  if (stallExcess >= 0 || lift <= 0 || drag <= 0 || Math.abs(Math.hypot(lift, drag) - weight) > .01 || upwardNormal <= 0) return null;
  const bodyShift = bodyShiftFromCg(-moment / upwardNormal, profile);
  return { speed, alpha, glideRatio:lift/drag, bodyShift, reachable: Math.abs(bodyShift) <= PILOT_SHIFT.maxBodyTravel };
}

// At fixed airspeed, solve for the incidence that needs zero pilot travel.
// At each candidate re-solve angle of attack: the tail also carries weight.
// A missing lift solution at the low end means the wing needs unloading.
export function trainerTailTrim(profile, speed=profile.trainer.designSpeed) {
  const {min,max,step}=trainerSettings.tailIncidence;
  const assess=tick=>{
    const incidence=+(tick*step).toFixed(2);
    const p=trainerProfile(profile.reference,{...profile.trainer,tailIncidence:incidence});
    const trim=trainerTrim(p,speed);
    return trim && {incidence,trim,p};
  };
  let lo=Math.round(min/step),hi=Math.round(max/step);
  while(lo<hi) {
    const mid=Math.floor((lo+hi)/2);
    const candidate=assess(mid);
    if (!candidate || candidate.trim.bodyShift<0) lo=mid+1;
    else hi=mid;
  }
  const candidates=[assess(hi)];
  if (hi>Math.round(min/step)) candidates.push(assess(hi-1));
  const best=candidates.filter(Boolean).sort((a,b)=>Math.abs(a.trim.bodyShift)-Math.abs(b.trim.bodyShift))[0];
  if (!best) return {reason:'lift'};
  // Require an actual sign change between adjacent hardware settings.
  // A fixed residual threshold would reject valid high-speed solutions
  // because the torque per 0.01 degree grows with dynamic pressure.
  const {incidence,trim,p}=best;
  const [upper,lower]=candidates;
  const bracketed=lower?.trim.bodyShift<=0 && upper?.trim.bodyShift>=0;
  if (!bracketed && Math.abs(trim.bodyShift)>1e-7) {
    return {reason:incidence===min || incidence===max ? 'range':'lift'};
  }
  const probe=trainerStaticProbe(p);
  const up=probe(trim.speed,trim.alpha+1e-5),down=probe(trim.speed,trim.alpha-1e-5);
  if (up.stallExcess>=0 || down.stallExcess>=0) return {reason:'lift'};
  if (up.moment>=down.moment) return {reason:'stability'};
  const matrix=longitudinalMatrix(glideEquilibrium(p,trim));
  const stable=matrix.residual<1e-4 && decays(matrix.columns);
  return {incidence,glideRatio:trim.glideRatio,stable};
}

// Walk the exact slider ticks. A design can have disjoint usable intervals
// (stall, stability or tail travel limits), so do not assume a single peak.
// Yield each sample to let the editor spread the work over multiple frames.
export function* trainerGlideCurve(profile) {
  const {min,max,step}=trainerSettings.designSpeed;
  for (let i=0;i<=Math.round((max-min)/step);i++) {
    const speed=+(min+i*step).toFixed(1);
    yield {speed,...trainerTailTrim(profile,speed)};
  }
}

export function bestGlide(samples) {
  let best;
  for (const point of samples) {
    if (point.stable!==false && point.glideRatio>(best?.glideRatio??0)) best=point;
  }
  return best;
}
