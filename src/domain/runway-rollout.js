import { catcherTarget, gripGap, rearGrips, rearScale, boomFacing, torsoLean } from './runway-grip.js';
import { runwayContacts, applyWingSupport, restSpeed } from './runway-contact.js';
import { landingGear, nominalCorneringStiffness, tyreClearance, tyreGaps, tyreFriction } from './ren-wheels.js';
import { advanceDrive, driveSnapshot, driveState } from './ren-drive.js';
import { carryRotorSpin, coupledRotor } from './ren-rotor-motion.js';
import { riderClimate, riderCriticalPower, updateReserve } from './ren-practice.js';
import { CG_HEIGHT } from './aircraft-dynamics.js';
import { advanceWake, createWake } from './ren-aerodynamics.js';
import { aircraftProfile } from './aircraft-profiles.js';
import { poweredFlightDynamics } from './powered-flight.js';
import { predictedCatcherStation, waitingTeam, rearCatchPoints, moveRunner, catcherSprint, catcherSideGap } from './runway-support.js';
import { REN_TAIL } from './ren-tail.js';
import { advanceControls } from './control-travel.js';
import { GRAVITY } from './units.js';

const profile = aircraftProfile('ren');
const wheelDepth = CG_HEIGHT + profile.deckClearance;
const pivotInertia = profile.rollInertia + profile.mass * wheelDepth ** 2;

const wingSupportLimitN = 110;
// A light pull while gathering the handling line. No line force was measured
// on film; the calm-flight comparison also runs with a completely slack line.
const defaultLineTakeupN = 5;
const gripLoadSeconds = .35;
const interceptRadius = .35; // m from the running lane at the handoff
const prepareDistance = 1.5; // m to start reaching, including vertical shortfall
const reachSeconds = .20; // assumed minimum time to reach from the running pose

// A receiver can move towards an intercept before the aircraft slows to
// running speed. Only a rendezvous with the actual grip point transfers load.
function intercept(member, role, sample, dt) {
  const target = catcherTarget(sample, role, member.holding && member.target?.direct);
  const { x, z: aft } = target;
  const { side } = role;
  const rear = !!role.gripY;
  const cos = Math.cos(sample.heading), sin = Math.sin(sample.heading);
  const gripX = sample.right + x * cos - aft * sin;
  const gripF = sample.forward - x * sin - aft * cos;
  const trackX = Math.sin(sample.track), trackF = Math.cos(sample.track);
  const alongTrack = (member.right - gripX) * trackX + (member.forward - gripF) * trackF;
  const waitAhead = !member.holding && sample.groundSpeed > 1 ? Math.max(0, alongTrack) : 0;
  // Stage to the side of the actual track. A body-axis offset can put
  // a runner ahead of the tail again during a ground loop. Close the
  // lane continuously over the last metre as the aircraft passes.
  const clearance = rear ? side * catcherSideGap * Math.min(1, waitAhead) : 0;
  const next = moveRunner(member, gripX + waitAhead * trackX + clearance * trackF,
    gripF + waitAhead * trackF - clearance * trackX, catcherSprint * dt);
  // During a ground loop the outside wing can sweep past a runner even
  // when the aircraft centre is slow enough to follow.
  const headingRate = (sample.pitchRate * Math.sin(sample.bank) + sample.yawRate * Math.cos(sample.bank)) / Math.cos(sample.pitch);
  const gripSpeed = Math.hypot(sample.groundSpeed * trackX + (gripF - sample.forward) * headingRate,
    sample.groundSpeed * trackF - (gripX - sample.right) * headingRate);
  const dx = next.right - sample.right, df = next.forward - sample.forward;
  if (rear) next.centre = target.centre;
  else next.target = { point: target.point, station: target.station, direct: target.direct, handY: Math.max(target.a.y, target.b.y) };
  // Progress belongs to the fixed-step runner, so a dropped render frame
  // cannot grant an instant catch. Do not raise arms towards an unreachable line.
  const gap = gripGap(target, dx * cos - df * sin, -df * cos - dx * sin,
    rear ? side * boomFacing : 0, rear ? rearScale : 1);
  const offset = Math.hypot(next.right - gripX, next.forward - gripF);
  const remaining = member.holding && !rear ? gap : Math.max(offset - interceptRadius, gap);
  const goal = Math.max(0, Math.min(1, 1 - remaining / prepareDistance));
  const previous = member.reach ?? 0;
  const step = dt / reachSeconds;
  next.reach = Math.max(previous - step, Math.min(previous + step, goal));
  // A wing runner can lean while loading the line. Once the hands close,
  // only losing reach releases it. The rear team needs matching speed
  // before braking. Both teams still run at the same capped foot speed.
  const canFollow = rear ? gripSpeed <= catcherSprint :
    member.holding || (gripSpeed - catcherSprint) * gripLoadSeconds <= torsoLean;
  next.holding = !clearance && canFollow && remaining === 0 && next.reach === 1;
  return next;
}

// Both wheels are on the fuselage centreline. They carry the residual weight
// but do not constrain bank like a pair of laterally separated landing wheels.
export function createLandingRoll(hull, contact, weather, gustOffset, {
  windField, wake = createWake(0, contact.rotorMode === 'swirl'), gear = landingGear,
  grassRolling, omitCamber, omitYawDamping = false, omitTipYaw = false, corneringStiffness = nominalCorneringStiffness,
  lineTakeupN = defaultLineTakeupN, observeLoads, grassWingFriction, tipSlipSpeed, observeTip,
  yawInertia = profile.yawInertia, instantRudder,
} = {}) {
  if (!Number.isFinite(yawInertia) || yawInertia <= 0 || !Number.isFinite(corneringStiffness) || corneringStiffness < 0)
    throw new RangeError('Invalid landing inertia or tyre stiffness');
  // Sensitivity runs vary inertia only after a matched approach.
  const airframe = yawInertia === profile.yawInertia ? profile : { ...profile, yawInertia };
  const trace = observeLoads ? {} : undefined;
  const dynamics = poweredFlightDynamics(airframe, { windSurface: 'runway', rotorMode: contact.rotorMode, edgeRight: 0, edgeForward: 0 }, weather, gustOffset, windField, { instantRudder });
  const resolve = runwayContacts(airframe, hull, dynamics.inertia, contact, {
    gear, stiffness: corneringStiffness, omitCamber, omitTipYaw, grassRolling,
    grassWingFriction, tipSlipSpeed, observeTip, location: state => state,
  });
  const team = contact.catchers ?? waitingTeam(predictedCatcherStation(contact), contact.forward);
  const { station } = team;
  let { left, right } = team;
  const rear = Object.entries(rearCatchPoints).map(([name, point]) => ({
    name, point: { ...point, ...rearGrips[name] }, runner: team[name], gripTime: 0,
  }));
  let catchReadyAt = null, wingCaughtAt = null, heldAtRestSeconds = 0;
  const controls = { elevatorDeg: contact.elevatorDeg ?? 0, rudderDeg: contact.rudderDeg ?? 0 };
  let bank = contact.bank, rollRate = contact.rollRate;
  let heading = contact.heading, track = contact.track, yawRate = contact.yawRate;
  let height = contact.height, verticalSpeed = contact.verticalSpeed;
  let pitch = contact.pitch, pitchRate = contact.pitchRate;
  let leftTip = contact.wing.leftTip, rightTip = contact.wing.rightTip;
  let leftTipRate = contact.wing.leftTipRate ?? 0, rightTipRate = contact.wing.rightTipRate ?? 0;
  // Resolve wing-first strikes until both axles share the load.
  let wingSteps = Math.abs(contact.contactSide) > 1 ? (gear ? 4 : 2) : 1;
  let leftLoadFraction = 0, rightLoadFraction = 0;

  const climate = riderClimate(weather, gustOffset);
  let shaftTorque, criticalPower, coastStart;

  // One contact solve supplies the wake, both horizontal forces and the
  // windmilling torque. Drift to the next point before applying its impulse.
  function coast(s, dt) {
    if (coupledRotor(contact.rotorMode)) coastStart = { ...s, pitch, bank, p: rollRate };
    const drive = advanceDrive(s, shaftTorque, 0, dt, { pitch, bank });
    const reserve = updateReserve(drive.workRate, s.reserve, dt, criticalPower);
    return { ...drive, t: s.t + dt, speed: s.speed, travel: s.travel + s.speed * dt, reserve, watts: 0 };
  }

  function advance(sample, dt, pitchInput = 0, rudderInput = 0, changes) {
    sample.pitch = pitch;
    sample.pitchRate = pitchRate;
    sample.heading = heading;
    sample.track = track;
    sample.yawRate = yawRate;
    sample.bank = bank;
    // Wing catchers can run alongside and steady the wing during rollout.
    // The hand force still requires an actual rendezvous with that wing.
    sample.height = height;
    left = intercept(left, { side: -1 }, sample, dt);
    right = intercept(right, { side: 1 }, sample, dt);
    catchReadyAt ??= sample.t;
    if (left.holding || right.holding) wingCaughtAt ??= sample.t;

    for (const member of rear) {
      member.runner = intercept(member.runner, member.point, sample, dt);
      member.gripTime = member.runner.holding ? member.gripTime + dt : 0;
    }
    const drift = sample.track - sample.heading;

    const state = { ...sample, wake, height, leftRunner: left, rightRunner: right,
      u: sample.groundSpeed * Math.cos(drift), v: sample.groundSpeed * Math.sin(drift), w: verticalSpeed,
      p: rollRate, q: pitchRate, r: yawRate, ...driveState(sample),
      leftTip, rightTip, leftTipRate, rightTipRate };
    // Tail loads use the mean angle over this substep. The visible
    // surfaces retain the end angle, including after a brief input.
    if (dt > 0) {
      advanceControls(controls, controls, pitchInput, rudderInput, dt, profile, changes, sample.t - dt, state);
    }
    Object.assign(sample, controls);
    const loads = dynamics.loadsAt(state, sample.t, 0, 0, trace);
    const rates = dynamics.rates(state, sample.t, 0, 0, loads, 0);
    shaftTorque = rates.shaftTorque;
    criticalPower = riderCriticalPower(climate, loads.air.speed);
    wake = advanceWake(wake, rates.wake, dt);
    // Each hand can lift its own side. The stiffness, damping and 110 N
    // limit are estimates for the simulation, applied only after arrival.
    const desiredMoment = -pivotInertia * (5 * bank + 3.5 * rollRate);
    leftLoadFraction = left.holding ? Math.min(1, leftLoadFraction + dt / gripLoadSeconds) : 0;
    rightLoadFraction = right.holding ? Math.min(1, rightLoadFraction + dt / gripLoadSeconds) : 0;
    // Advance unconstrained motion first, in the same airframe model as flight.
    // Remove heading-axis transport from the horizontal accelerations.
    const aeroSideN = profile.mass * (rates.v + rates.heading * state.u);
    const v = { u: state.u + (rates.u - rates.heading * state.v) * dt,
      v: state.v + aeroSideN * dt / profile.mass, w: verticalSpeed + rates.w * dt,
      p: rollRate + rates.p * dt, q: pitchRate + rates.q * dt, r: yawRate + rates.r * dt,
      leftTipRate: leftTipRate + rates.leftTipRate * dt,
      rightTipRate: rightTipRate + rates.rightTipRate * dt };
    // Tension only pulls downward. An upward force needs both palms on
    // the panel. Each force also bends the wing and changes wheel loading.
    const low = desiredMoment > 0 ? left : right;
    const high = low === left ? right : left;
    const lift = low.holding && low.target.direct;
    const pull = high.holding && !high.target.direct;
    const share = lift && pull ? .5 : 1;
    for (const runner of [left, right]) {
      const { direct, point } = runner.target;
      const fraction = runner === left ? leftLoadFraction : rightLoadFraction;
      const force = Math.min(wingSupportLimitN, share * Math.abs(desiredMoment) / Math.max(1, Math.abs(point.x)));
      const support = runner === low && lift ? force : runner === high && pull ? -force : 0;
      runner.verticalN = fraction * Math.max(-wingSupportLimitN, support - (direct ? 0 : lineTakeupN));
    }
    // The coast prediction locates the step along the runway. Resolve the
    // transmission with the same torque used for this angular impulse.
    if (dt && rates.shaft && coastStart) rates.shaft.step(coastStart, v, rates, dt);
    const preImpactRoll = v.p;
    applyWingSupport(v, airframe, dynamics.inertia, loads.axes, left, right, dt);
    const reaction = resolve(state, loads.axes, v, dt, rear);
    sample.catcherBrakeN = reaction.catcherBrakeN;
    sample.frontWheelAngle = reaction.frontWheelAngle;
    sample.rearWheelAngle = reaction.rearWheelAngle;
    sample.frontRimSpeed = reaction.frontRimSpeed;
    sample.rearRimSpeed = reaction.rearRimSpeed;
    const { front, rear: rearNormal, side, wheelGap, wingGap, tipDragN, tipSideN, tipYawNm, tipSlipWorkJ } = reaction;
    const tipNormal = reaction.left + reaction.right;
    const wheelNormal = front + rearNormal;

    sample.wheelsOnGround = wheelNormal > 0 || (!dt && wheelGap < 1e-6);
    sample.scrapingWing = tipNormal > 0 || (!dt && wingGap < 1e-6) ? (side < 0 ? 'left' : 'right') : null;
    const { cp, sp, cb, sb } = loads.axes;
    const freeHeading = (v.q * sb + v.r * cb) / cp;
    const forwardSpeed = v.u;
    // During recovery the crew can still be levelling the aircraft.
    // A stationary CG need not mean a stationary hub. Capture the final
    // translational impulse within rolling resistance and the friction cone.
    const holdN = dt ? -profile.mass * v.v / dt : 0;
    const holdForwardN = dt ? profile.mass * forwardSpeed / dt : 0;
    const brakeN = holdForwardN + reaction.frontDragN + reaction.rearDragN;
    sample.wheelsStopped = reaction.wheelsStopped;
    const atRest = wheelNormal > 0 && (sample.groundSpeed === 0 ||
      (reaction.wheelsStopped && Math.abs(v.v) < restSpeed && Math.abs(brakeN) <= reaction.rollingLimitN))
      && Math.hypot(brakeN, reaction.tyreSideN + holdN) <= tyreFriction * wheelNormal;
    const tyreSideN = reaction.tyreSideN + (atRest ? holdN : 0);
    const lateralSpeed = v.v;
    if (dt > 0) {
      sample.groundSpeed = atRest ? 0 : Math.hypot(forwardSpeed, lateralSpeed);
      if (sample.groundSpeed > 0) track = heading + Math.atan2(lateralSpeed, forwardSpeed);
    }
    sample.frontPavedFraction = reaction.frontPavedFraction;
    sample.rearPavedFraction = reaction.rearPavedFraction;
    sample.frontLoadN = front;
    sample.rearLoadN = rearNormal;
    sample.wheelLoad = wheelNormal / (profile.mass * GRAVITY);
    sample.sideslipDeg = loads.air.beta;
    sample.headwind = loads.air.headwind;
    sample.updraft = loads.air.updraft;
    sample.speed = loads.air.speed;
    sample.criticalPower = criticalPower;
    sample.aeroSideN = aeroSideN;
    sample.tyreSideN = tyreSideN;
    // Keep the existing empirical heading damping separate from tyre yaw.
    let headingRate = freeHeading;
    if (wheelNormal && !omitYawDamping) {
      headingRate *= 1 - .7 * dt;
      if (sample.groundSpeed < .15) headingRate *= Math.exp(-6 * dt);
    }
    const delta = headingRate - freeHeading;
    // Resolve the body yaw impulse separately from heading about runway
    // vertical. At a bank these are different projections.
    observeLoads?.({ dt, time: sample.t - contact.t, leftHeld: left.holding, rightHeld: right.holding,
      frontSideYawNm: reaction.frontSideYawNm, rearSideYawNm: reaction.rearSideYawNm,
      wingYawNm: loads.yawMoment, finYawNm: -REN_TAIL.vertical.arm * trace.finSideN,
      freeYawNm: rates.r * yawInertia, dampingYawNms: cb * cp * delta * yawInertia,
      yawRateBefore: yawRate, yawRateAfter: v.r + cb * cp * delta,
      tipYawNm, tipDragN, tipSideN, tipSlipWorkJ, tyreYawNm: reaction.tyreYawNm, tyreSideN, aeroSideN,
      catcherPitchNm: reaction.catcherPitchNm, frontDragN: reaction.frontDragN, rearDragN: reaction.rearDragN, dragPitchNm: reaction.dragPitchNm,
      slipMps: state.v, wheelNormalN: wheelNormal, frontNormalN: front, rearNormalN: rearNormal, tipNormalN: tipNormal });
    heading += headingRate * dt;
    pitch += (v.q * cb - v.r * sb) * dt;
    bank += (v.p + sp * freeHeading) * dt;
    pitchRate = v.q + sb * cp * delta;
    rollRate = v.p - sp * delta;
    yawRate = v.r + cb * cp * delta;
    if (dt && rates.shaft && coastStart) {
      carryRotorSpin(v, rollRate - preImpactRoll);
      Object.assign(sample, driveSnapshot(v, 0));
      coastStart = null;
    }
    verticalSpeed = v.w;
    height += verticalSpeed * dt;
    leftTipRate = v.leftTipRate;
    rightTipRate = v.rightTipRate;
    leftTip += leftTipRate * dt;
    rightTip += rightTipRate * dt;
    sample.wing = { ...contact.wing, leftTip, rightTip, leftTipRate, rightTipRate,
      leftMoment: loads.structure.leftMoment, rightMoment: loads.structure.rightMoment,
      utilization: loads.structure.utilization };
    sample.pitch = pitch;
    sample.pitchRate = pitchRate;
    sample.heading = heading;
    sample.track = track;
    sample.yawRate = yawRate;
    sample.tipDragN = tipDragN * Math.cos(drift) - tipSideN * Math.sin(drift);
    sample.bank = bank;
    sample.rollRate = rollRate;
    sample.height = height;
    sample.verticalSpeed = verticalSpeed;
    const gap = tyreClearance(profile.wheelStations, wheelDepth, height, pitch, bank);
    tyreGaps(gap, sample);
    if (front > 0 && rearNormal > 0) wingSteps = 1;
    const impactSpeed = gear ? Math.max(gap.front < .025 ? Math.abs(reaction.frontRate) : 0,
      gap.rear < .025 ? Math.abs(reaction.rearRate) : 0) : 0;
    // One outer tick is 8.33 ms. Resolve the fast compression near the
    // runway without substepping the entire coast or cruising flight.
    advance.substeps = impactSpeed > 1.3 ? 64 : impactSpeed > .7 ? 16 : impactSpeed > .025 ? 8 : tipNormal > 0 ? 4 : wingSteps;
    sample.bottomHeight = wheelNormal || tipNormal ? 0 : Math.max(0, Math.min(sample.wheelGap, wingGap));
    sample.touchdownAt = contact.t;
    sample.catchReadyAt = catchReadyAt;
    sample.wingCaughtAt = wingCaughtAt;
    sample.caughtWing = left.holding && right.holding ? 'both' : left.holding ? 'left' : right.holding ? 'right' : null;
    sample.catchers = { station, left, right };
    for (const member of rear) sample.catchers[member.name] = member.runner;
    const secured = sample.groundSpeed === 0 && left.holding && right.holding && rear.every(member => member.runner.holding);
    heldAtRestSeconds = secured ? heldAtRestSeconds + dt : 0;
    // In crosswind a supported wing can settle at a small non-zero bank.
    return secured && ((Math.abs(bank) < .004 && Math.abs(rollRate) < .01) || heldAtRestSeconds >= 4);
  }
  return Object.assign(advance, { coast, substeps: wingSteps });
}
