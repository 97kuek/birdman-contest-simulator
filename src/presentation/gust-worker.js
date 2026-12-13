import { freeGustTrial } from '../domain/ren-gust-trial.js';

// The reference wing still bends. Its response only depends on wind side.
const reference = new Map();
self.onmessage = ({ data: { parameters, side, current } }) => {
  const wind = side === 'left' ? { left: .2 } : { left: 0, right: .2 };
  const trial = freeGustTrial(parameters, wind);
  if (trial.truncated) return self.postMessage({ current });
  if (!reference.has(side)) reference.set(side, freeGustTrial(null, wind));
  const locked = reference.get(side);
  if (locked.truncated) return self.postMessage({ current });
  for (const [i, s] of trial.samples.entries()) {
    s.lockedBank = locked.samples[i].bank;
    s.lockedPitch = locked.samples[i].pitch;
  }
  self.postMessage({ current, samples: trial.samples, offset: parameters.offset });
};
