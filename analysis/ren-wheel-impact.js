// Compare loads over the same physical time interval at each axle, even
// when the integrator changes its subdivision during the impact.
import { pathToFileURL } from 'node:url';
import { landingGear } from '../src/domain/ren-wheels.js';
import { landing } from './ren-runway-touchdown.js';

export function measureImpact(bank, speed, steps, gear = landingGear) {
  const axle = () => ({ contactS: null, peakN: 0, impulseNs: 0, compressionMM: 0 });
  const front = axle(), rear = axle();
  let dt;
  function observe(wheel, t, force, depth) {
    if (force > 0) wheel.contactS ??= t - dt;
    if (wheel.contactS == null) return;
    const interval = Math.min(dt, wheel.contactS + .15 - (t - dt));
    if (interval <= 0) return;
    wheel.peakN = Math.max(wheel.peakN, force);
    wheel.impulseNs += force * interval;
    wheel.compressionMM = Math.max(wheel.compressionMM, depth * 1000);
  }
  landing(bank, { speed, steps, gear,
    observeLoads(loads) { dt = loads.dt; },
    observePose(s, phase) {
      if (phase !== 'rollout' || !dt) return;
      observe(front, s.t, s.frontLoadN, s.frontCompression);
      observe(rear, s.t, s.rearLoadN, s.rearCompression);
    },
  });
  return { front, rear };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cases = [['rigid', null], ['standard', landingGear]];
  for (const key of ['stiffness', 'damping']) for (const factor of [.5, 2])
    cases.push([key + '*' + factor, { ...landingGear, [key]: landingGear[key] * factor }]);
  console.log('model,bank_deg,speed_mps,hz,axle,interval_start_s,peak_N,impulse_Ns,compression_mm');
  for (const [name, gear] of cases) {
    const conditions = name === 'standard' || !gear ? [[0, 7], [18, 5], [18, 8]] : [[0, 7]];
    for (const [bank, speed] of conditions) for (const hz of [120, 240]) {
      const result = measureImpact(bank, speed, hz, gear);
      for (const [side, wheel] of Object.entries(result))
        console.log([name, bank, speed, hz, side, ...Object.values(wheel).map(v => v?.toFixed(5))].join(','));
    }
  }
}
