// Hold the entry fixed. Separate surface friction from low-speed creep.
import { wingFriction } from '../src/domain/runway-contact.js';
import { landing } from './ren-runway-touchdown.js';

const trials = [];
for (const bank of [15, 18]) for (const crosswind of [-.5, 0, .5]) {
  for (const [ratio, tipSlipSpeed] of [[1, .3], [.5, 0], [1, 0], [1.5, 0]]) {
    let turfNs = 0, pavedNs = 0, staticNs = 0, slowNs = 0;
    let minRight = Infinity, maxRight = -Infinity, yawNms = 0;
    const grassWingFriction = wingFriction * ratio;
    const run = landing(bank, {
      windField: () => ({ crosswind, headwind: 0, updraft: 0 }),
      grassWingFriction, tipSlipSpeed,
      observeTip({ right, paved, slip, normalNs, yawNms: yaw }) {
        minRight = Math.min(minRight, right);
        maxRight = Math.max(maxRight, right);
        if (paved) pavedNs += normalNs;
        else turfNs += normalNs;
        if (slip < 1e-6) staticNs += normalNs;
        if (slip < .3) slowNs += normalNs;
        yawNms += yaw;
      },
    });
    trials.push({ bank, crosswind, grassWingFriction, tipSlipSpeed, minRight, maxRight,
      turfNs, pavedNs, staticNs, slowNs, yawNms, ...run });
  }
}
console.log(JSON.stringify(trials, null, 2));
