// Reproduce the recorded 300 → 203 → 0 W Fujikawa trial. Default observation is 60 Hz;
// the production runway integrator takes its normal 1/120 s physics steps.
import { pathToFileURL } from 'node:url';
import { createRunwayTrial } from '../src/application/runway-trial.js';
import { runwayLength, shouldCallForLanding, wingLaneStagger } from '../src/domain/runway-support.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';

export function measureCatcherApproach(hull, options = {}) {
  const result = runApproach(hull, 'calm', 0, options);
  if (result.phase === 'aborted') throw new Error(result.reason);
  return result;
}

export function runApproach(hull, weather, gustOffset, options = {}) {
  const { hz = 60, rudder, observe, ...trialOptions } = options;
  const trial = createRunwayTrial(hull, weather, gustOffset, { ...trialOptions, preSpin: true });
  const result = { peakBank: 0 };
  let watts = 300;
  for (let tick = 0; tick <= 180 * hz; tick++) {
    const t = tick / hz;
    const { phase, sample: s, reason } = trial.advance(t, 0, rudder?.(t) ?? 0, watts);
    observe?.(s, phase);
    if (s.liftOffAt != null && watts === 300) {
      result.lift = s.liftOffAt;
      watts = 203;
    }
    if (tick === 60 * hz) {
      result.speed60 = s.groundSpeed;
      result.clearance60 = s.bottomHeight;
    }
    if (phase === 'flight' && watts === 203 && shouldCallForLanding(s, runwayLength)) {
      result.call = t;
      watts = 0;
    }
    const runner = s.catchers?.frame;
    if (result.call != null && runner && Math.abs(runner.forward - s.forward) <= 2 &&
                                         Math.abs(runner.right - s.right) <= 2.5) result.abreast ??= s.t;
    if (s.touchdownAt != null) {
      result.touch = s.touchdownAt;
      if (s.frontLoadN > 0) result.frontWheel ??= s.t;
      if (s.rearLoadN > 0) result.rearWheel ??= s.t;
      for (const role of ['left', 'right', 'frame', 'tail']) {
        if (s.catchers[role].holding) result[role] ??= s.t;
      }
      const degrees = s.bank * 180 / Math.PI;
      if (Math.abs(degrees) > Math.abs(result.peakBank)) result.peakBank = degrees;
      if (s.groundSpeed === 0) result.stop ??= s.t;
    }
    if (phase === 'landed' || phase === 'aborted')
      return { ...result, phase, reason, elapsed: s.t, endForward: s.forward, endRight: s.right };
  }
  throw new Error('Runway trial did not finish');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const hull = modelHull(createRenAircraft());
  const cases = [
    ['left inboard', { wingStagger: wingLaneStagger }],
    ['right inboard', { wingStagger: -wingLaneStagger }],
    ['equal lanes', { wingStagger: 0 }],
    ['left inboard, slack line', { wingStagger: wingLaneStagger, lineTakeupN: 0 }],
  ];
  console.table(cases.map(([approach, options]) => {
    const r = measureCatcherApproach(hull, options);
    const relative = key => +(r[key] - r.touch).toFixed(3);
    return { approach, liftS: +r.lift.toFixed(3), speed60Mps: +r.speed60.toFixed(3),
      clearance60M: +r.clearance60.toFixed(3), callS: +r.call.toFixed(3), callToAbreastS: +(r.abreast - r.call).toFixed(3), touchFromGoS: +r.touch.toFixed(3),
      rearWheelS: relative('rearWheel'), frontWheelS: relative('frontWheel'),
      leftS: relative('left'), rightS: relative('right'), frameS: relative('frame'), tailS: relative('tail'),
      stopS: relative('stop'), peakBankDeg: +r.peakBank.toFixed(4) };
  }));
}
