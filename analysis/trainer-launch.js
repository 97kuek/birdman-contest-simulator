// Compare one change at a time, with the same gust phase at the launch edge.
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { launchProfile } from '../src/domain/launch.js';
import { trainerLaunch } from '../src/domain/trainer-launch.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

function trial(name,design={},handling={}) {
  const p=aircraftProfile('custom',design);
  const base=launchProfile(1,0,0,p.deckClearance,p.mass);
  const launch=trainerLaunch(p,base,{weather:'day-easy',handling});
  const {u,w,q,pitch,p:rollRate}=launch.releaseMotion;
  const [left,rear,right]=launch.crew.map(r=>r.handoff);
  const f=n=>+n.toFixed(3);
  return {name,kg:f(p.mass),leftM:f(left.travel),rightM:f(right.travel),
    leftSec:f(left.at-launch.duration),rightSec:f(right.at-launch.duration),rearSec:f(rear.at-launch.duration),
    speed:f(launch.speed),pathDeg:f(Math.atan2(w,u)/rad),pitchDeg:f(pitch/rad),pitchDegSec:f(q/rad),rollDegSec:f(rollRate/rad)};
}

console.table([
  trial('標準'),trial('主翼前50mm',{mount:-50}),trial('主翼後50mm',{mount:50}),
  trial('搭乗前50mm',{seat:-50}),trial('搭乗後50mm',{seat:50}),trial('乗員68kg',{pilot:68}),
  trial('翼持ち2.5m',{},{station:2.5}),trial('翼弦78%',{},{grip:.78}),
  trial('徐々に離す',{},{fade:.3}),trial('左右早め',{},{leftEarly:.5,rightEarly:.5}),
  trial('左早め',{},{leftEarly:.5}),trial('右早め',{},{rightEarly:.5}),
]);
