// Matched post-contact experiments. Body yaw impulses are signed positive
// to the right. The change in runway heading also depends on bank and pitch.
import { pathToFileURL } from 'node:url';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { nominalCorneringStiffness } from '../src/domain/ren-wheels.js';
import { flyApproach, steeringPulses } from './ren-runway-touchdown.js';

const nominal = aircraftProfile('ren').yawInertia;
const windowS = .5;

export function landingYaw({ corneringStiffness = nominalCorneringStiffness, yawRatio = 1,
  omitYawDamping = false, instantAir = false, instantRoll = false } = {}) {
  const yawInertia = nominal * yawRatio;
  const impulse = { wing: 0, fin: 0, otherFree: 0, frontSide: 0, rearSide: 0, damping: 0 };
  let elapsed = 0, initial, final, firstFrontS = null, firstRearS = null;
  function observeLoads(s) {
    if (!s.dt) return;
    if (s.frontNormalN > 0) firstFrontS ??= s.time;
    if (s.rearNormalN > 0) firstRearS ??= s.time;
    if (s.time > windowS + 1e-8) return;
    initial ??= s.yawRateBefore;
    final = s.yawRateAfter;
    elapsed += s.dt;
    impulse.wing += s.wingYawNm * s.dt;
    impulse.fin += s.finYawNm * s.dt;
    impulse.otherFree += (s.freeYawNm - s.wingYawNm - s.finYawNm) * s.dt;
    impulse.frontSide += s.frontSideYawNm * s.dt;
    impulse.rearSide += s.rearSideYawNm * s.dt;
    impulse.damping += s.dampingYawNms;
  }
  const run = flyApproach(steeringPulses, { instantRudder: instantAir, omitYawDamping,
    rollout: { corneringStiffness, yawInertia, instantRudder: instantRoll, observeLoads } });
  const samples = run.samples.filter(s => s.t >= 0);
  const minimum = samples.reduce((a, b) => a.headingDeg < b.headingDeg ? a : b);
  const total = (final - initial) * yawInertia;
  if (!Number.isFinite(total) || Math.abs(elapsed - windowS) > 1e-8) throw new Error('Incomplete impulse window');
  impulse.otherContact = total - Object.values(impulse).reduce((a, b) => a + b, 0);
  return { corneringStiffness, yawRatio, omitYawDamping, instantAir, instantRoll,
    contact: { time: run.touch, rightM: run.right, headingDeg: run.headingDeg,
      bankDeg: samples[0].bankDeg, trackDeg: samples[0].trackDeg, slipMps: samples[0].slipMps,
      rudderDeg: samples[0].rudderDeg, turnDegS: samples[0].turnDegS },
    minimumS: minimum.t, minimumDeg: minimum.headingDeg, returnS: run.returnS ?? null,
    offsetM5: samples.at(-1).offsetM, leftGripS: run.leftS, rightGripS: run.rightS,
    firstFrontS, firstRearS, impulseNms: { ...impulse, total } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = [];
  for (const corneringStiffness of [0, 2, 4, 8]) for (const yawRatio of [.8, .9, 1])
    for (const omitYawDamping of [false, true]) rows.push(landingYaw({ corneringStiffness, yawRatio, omitYawDamping }));
  rows.push(landingYaw({ instantRoll: true }));
  const first = JSON.stringify(rows[0].contact);
  if (rows.some(r => JSON.stringify(r.contact) !== first)) throw new Error('Different approaches');
  rows.push(landingYaw({ instantAir: true }), landingYaw({ instantAir: true, instantRoll: true }));
  console.log(JSON.stringify({ nominal, windowS, rows }, null, 2));
}
