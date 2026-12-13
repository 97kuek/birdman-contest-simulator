import { CG_HEIGHT } from './aircraft-dynamics.js';
import { riderReaction } from './ren-rider-motion.js';
import { runwayContacts } from './runway-contact.js';
import { landingGear, tyreContact, tyreClearance, tyreGaps, wheelFrame, wheelPose } from './ren-wheels.js';

export const startForward = 38;
// Combined push from the starters. The force and hand-off limits are
// assumptions, documented separately from the field footage.
const starterPeakN = 120;
const releaseSeconds = 5.5, releaseTravel = 18, releaseSpeed = 6;

export function starterForce(s) {
  const margin = Math.min(1, s.t / .45, releaseSeconds - s.t, (releaseTravel - s.travel) / 2, releaseSpeed - s.speed);
  return starterPeakN * Math.max(0, margin);
}

export function startersReleased(s) {
  return s.t >= releaseSeconds - 1e-9 || s.travel >= releaseTravel || s.speed >= releaseSpeed;
}

export function runwayRoll(profile, inertia, friction, push, riderMotion = true) {
  const rider = riderMotion && riderReaction(profile, inertia);
  const [nose, main] = profile.wheelStations;
  const depth = CG_HEIGHT + profile.deckClearance;
  const arm = profile.propulsion.shaftHeight - CG_HEIGHT;
  // Reuse rider input storage across the 120/240 Hz steps.
  const before = { v: 0, p: 0, r: 0, bank: 0, heading: 0 };
  const solve = runwayContacts(profile, {}, inertia, {}, { rolling: friction, gear: landingGear, stiffness: 0 });

  function park(weight) {
    const frontLoadN = weight * main / (main - nose), rearLoadN = weight - frontLoadN;
    const frontCompression = frontLoadN / landingGear.stiffness;
    const rearCompression = rearLoadN / landingGear.stiffness;
    const sp = (rearCompression - frontCompression) / (main - nose);
    const pitch = Math.asin(sp);
    const height = nose * sp - tyreContact(depth, Math.cos(pitch), sp, 1, 0).bottom - frontCompression;
    return { ...wheelPose(0, 0), frontLoadN, rearLoadN, frontCompression, rearCompression,
      pitch, height, q: 0, w: 0, wheelGap: 0 };
  }

  function step(s, mid, rate, dt, held, drive) {
    const { cp, sp } = rate.axes;
    const force = held ? -profile.mass * rate.u : push(mid);
    // Push horizontally at the boom. The vertical and pitching response
    // includes the coupled wing mass; the crew still guides roll and yaw.
    const hit = inertia.impulseResponse(-force * sp, -force * arm, 0);
    const correction = hit.normal + force * sp / profile.mass;
    const v = { u: held ? 0 : s.speed + dt * (rate.u + force / profile.mass - sp * correction),
      w: s.w + dt * (rate.w + cp * correction), q: s.q + dt * (rate.q + hit.pitch),
      p: 0, r: 0, v: 0, leftTipRate: s.leftTipRate + dt * (rate.leftTipRate + hit.left),
      rightTipRate: s.rightTipRate + dt * (rate.rightTipRate + hit.right) };
    if (rider) {
      before.u = s.speed;
      before.w = s.w;
      before.q = s.q;
      before.pitch = s.pitch;
      before.crankAngle = s.crankAngle;
      before.inputOmega = s.inputOmega;
      const after = { ...v, bank: 0, heading: 0, pitch: s.pitch + dt * s.q,
        crankAngle: drive.crankAngle, inputOmega: drive.inputOmega };
      rider(before, after, dt);
      v.w = after.w;
      v.q = after.q;
      if (!held) v.u = after.u;
      const flex = (after.leftTipRate - v.leftTipRate + after.rightTipRate - v.rightTipRate) / 2;
      v.leftTipRate += flex;
      v.rightTipRate += flex;
    }
    const load = solve(s, { cp: Math.cos(s.pitch), sp: Math.sin(s.pitch), cb: 1, sb: 0 }, v, dt, undefined, held);
    const height = s.height + dt * v.w, pitch = s.pitch + dt * v.q;
    const speed = held ? 0 : Math.max(0, v.u);
    return { speed, travel: s.travel + dt * (s.speed + speed) / 2, pitch, height, w: v.w, q: v.q,
      leftTipRate: v.leftTipRate, rightTipRate: v.rightTipRate,
      ...wheelFrame(load), ...tyreGaps(tyreClearance(profile.wheelStations, depth, height, pitch)),
      frontLoadN: load.front, rearLoadN: load.rear, wheelSupport: load.front + load.rear };
  }
  return { park, step };
}
