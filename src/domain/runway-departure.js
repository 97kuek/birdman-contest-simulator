import { GRAVITY } from './units.js';
import { runwayLine } from './ren-wing.js';
import { CG_HEIGHT } from './aircraft-dynamics.js';
import { landingGear, tyreClearance, tyreGaps, tyreRadius, wheelFrame, wheelPose } from './ren-wheels.js';
import { runwayContacts } from './runway-contact.js';
import { attitude } from './body-motion.js';

export function createRunwayDeparture(profile, pullN = runwayLine.takeupN, corneringStiffness, omitCamber) {
  if (!Number.isFinite(pullN) || pullN < 0) throw new RangeError('Invalid handling line tension.');
  const depth = CG_HEIGHT + profile.deckClearance;
  let liftOff = null, departureComplete = false, last = 0, gear, solve, massModel, location;

  function atWheel(next, shape) {
    const { contactAft: aft, contactSide: side } = shape;
    const hubUp = tyreRadius - depth;
    const hubSide = hubUp * Math.sin(next.bank);
    const pitchOffset = hubUp * Math.cos(next.bank) * Math.sin(next.pitch);
    return profile.wheelStations.some(z =>
      Math.hypot(aft - z * Math.cos(next.pitch) - pitchOffset, side - hubSide) <= tyreRadius);
  }

  function wheelsAt(seconds) {
    if (!gear) return;
    return seconds === last ? gear : wheelPose(0, 0, Math.max(0, seconds - last), gear);
  }

  return {
    lineForceAt(seconds) {
      return !liftOff || seconds < liftOff.seconds + runwayLine.releaseDelay ? pullN : 0;
    },
    get liftOff() { return liftOff; },
    release(frame, inertia, toRunway) {
      location = toRunway;
      gear = wheelFrame(frame);
      massModel = inertia;
    },
    wheelsAt, atWheel,
    supportWheel(next, shape, clearance, watts, seconds, state, dt) {
      if (!liftOff && clearance >= tyreRadius)
        liftOff = { seconds, forwardTravel: next.forward - profile.releaseWheelAft };
      if (clearance >= profile.deckClearance) departureComplete = true;
      if (departureComplete || !gear || watts <= 0 || clearance > 0 || !atWheel(next, shape)) {
        solve = undefined;
        return false;
      }
      // A skip is part of the powered departure. Use the same axle inertia,
      // unilateral tyre stiffness and grip as at landing. Do not run this
      // solver through a wing, nose or propeller strike.
      solve ??= runwayContacts(profile, {}, massModel, wheelsAt(seconds - dt), {
        gear: landingGear, stiffness: corneringStiffness, omitCamber, location,
      });

      const axes = attitude(state);
      const freeHeadingRate = (next.q * axes.sb + next.r * axes.cb) / axes.cp;
      const load = solve(state, axes, next, dt);
      last = seconds;
      const support = load.front + load.rear;
      if (support || clearance < 0) {
        const { cp, sp, cb, sb } = axes;
        // The airborne predictor already integrated the free turn.
        // Add only the change due to contact and rotate the speed axes.
        const turn = dt * ((next.q * sb + next.r * cb) / cp - freeHeadingRate);
        const c = Math.cos(turn), s = Math.sin(turn), u = next.u;
        next.heading += turn;
        next.u = u * c + next.v * s;
        next.v = next.v * c - u * s;
        next.height = state.height + dt * next.w;
        next.pitch = state.pitch + dt * (next.q * cb - next.r * sb);
        next.bank = state.bank + dt * (next.p + sp * (next.q * sb + next.r * cb) / cp);
      }
      gear = { ...wheelFrame(load), ...tyreGaps(tyreClearance(profile.wheelStations, depth, next.height, next.pitch, next.bank)),
        frontPavedFraction: load.frontPavedFraction, rearPavedFraction: load.rearPavedFraction,
        tyreSideN: load.tyreSideN, tyreYawNm: load.tyreYawNm, frontSideN: load.frontSideN, rearSideN: load.rearSideN,
        frontLoadN: load.front, rearLoadN: load.rear, wheelLoad: support / (profile.mass * GRAVITY) };
      return support > 0 || clearance < 0;
    },
  };
}
