import { freeGustTrial } from '../src/domain/ren-gust-trial.js';
import { RADIANS_PER_DEGREE } from '../src/domain/units.js';

const omitGustResponse = process.argv.includes('--motion-only');
const degrees = radians => (radians / RADIANS_PER_DEGREE).toFixed(5);
console.log('left_mps,right_mps,GJ_Nm2,hz,bank_deg,bank_s,pitch_deg,pitch_s,left_mm,right_mm,left_deg,right_deg,drift5_m,height5_m,speed5_mps');
for (const [left, right] of [[0,0], [.02,0], [.2,0], [0,.2]]) {
  for (const [rigidity, hz] of [[null,240], [2000,240], [2000,480], [4000,240]]) {
    const { samples, truncated } = freeGustTrial(rigidity && { rigidity, offset: .1 }, { left, right, hz, omitGustResponse });
    if (truncated) throw new Error(truncated);
    const peak = key => samples.reduce((a,b) => Math.abs(a[key]) >= Math.abs(b[key]) ? a : b);
    const bank = peak('bank'), pitch = peak('pitch'), end = samples.at(-1);
    console.log([left, right, rigidity ?? 'locked', hz, degrees(bank.bank), bank.t.toFixed(4),
      degrees(pitch.pitch), pitch.t.toFixed(4), (1000*peak('leftBend').leftBend).toFixed(3),
      (1000*peak('rightBend').rightBend).toFixed(3), degrees(peak('leftTwist').leftTwist),
      degrees(peak('rightTwist').rightTwist), end.right.toFixed(6), end.height.toFixed(6), end.speed.toFixed(6)].join(','));
  }
}
