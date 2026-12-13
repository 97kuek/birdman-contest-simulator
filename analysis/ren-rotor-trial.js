import { pathToFileURL } from 'node:url';
import { createRunwayTrial } from '../src/application/runway-trial.js';
import { runwayLength, shouldCallForLanding } from '../src/domain/runway-support.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const inputHz = 60;

// Use the same scripted controls for every rotor. The pulse is a sensitivity
// test, independent of the simulated heading, wind or lateral displacement.
// A steady input, if specified, ends with the 0 W command.
export function runRotorTrial(hull, rotorMode, leftSeconds = 0, start = 48, poweredRudder = 0) {
  const trial = createRunwayTrial(hull, 'calm', 0, { preSpin: true, rotorMode });
  let watts = 300, peakDrift = 0, call;
  const end = start + leftSeconds;
  for (let i = 1; i <= 120 * inputHz; i++) {
    const from = (i - 1) / inputHz, to = i / inputHz;
    // Sample the landing cue at 60 Hz but deliver control edges at event time.
    if (from < start && start < to) trial.advance(start, 0, 0, watts);
    if (from < end && end < to) trial.advance(end, 0, -1, watts);
    const turn = to > start && to <= end ? -1 : (watts ? poweredRudder : 0);
    const result = trial.advance(to, 0, turn, watts);
    const { phase, sample } = result;
    if (sample.liftOffAt != null && watts === 300) watts = 203;
    if (phase === 'flight' && watts === 203 && shouldCallForLanding(sample, runwayLength)) {
      watts = 0;
      call = i / inputHz;
    }
    peakDrift = Math.max(peakDrift, Math.abs(sample.right));
    if (phase === 'landed' || phase === 'aborted') return { ...result, watts, peakDrift, call };
  }
  throw new Error('120秒以内に試技が終了しなかった');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const hull = modelHull(createRenAircraft());
  console.log('mode,start_s,left_s,powered_rudder,end,lift_s,call_s,contact_s,end_s,forward_m,right_m,maxAbsRight_m');
  for (const mode of ['axial', 'oblique', 'coupled', 'swirl']) {
    const pulses = mode === 'coupled'
      ? [[0], [12 / inputHz], [14 / inputHz], [.254], [.23, 44], [16 / inputHz], [.233, 48], [.233, 48.001]]
      : mode === 'swirl' ? [0, -.028, -.0297, -.03, -.03046, -.0306, -.032].map(turn => [0, 48, turn]) : [[0]];
    for (const [seconds, start = 48, turn = 0] of pulses) {
      const { phase, reason, sample: s, call, peakDrift } = runRotorTrial(hull, mode, seconds, start, turn);
      const values = [s.liftOffAt, call, s.touchdownAt, s.t, s.forward, s.right, peakDrift];
      console.log([mode, start, seconds, turn, reason ?? phase, ...values.map(x => x?.toFixed(6))].join(','));
    }
  }
}
