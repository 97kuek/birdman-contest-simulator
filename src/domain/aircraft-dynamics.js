import { attitude, bodyMotion } from './body-motion.js';
import { flightDensity } from './atmosphere.js';
import { horizontalTailLoad, liftCoefficient } from './aerodynamic-lift.js';
import { aircraftProfile } from './aircraft-profiles.js';
import { LAUNCH } from './launch.js';
import { bodyShiftFromCg, cgShiftFromBody, weightShiftRate } from './pilot-shift.js';
import { courseAt } from './race2025.js';
import { GRAVITY, RADIANS_PER_DEGREE } from './units.js';
import { solveWingStructure, wingBendShape } from './wing-structure.js';
import { WEATHER, WIND_RISE_METRES, windAt } from './weather.js';

export { BASE_DESIGN, RUDDER_LIMIT_DEG } from './aircraft-profiles.js';
export const CG_HEIGHT = 0.45;

const GROUND_EFFECT = Object.freeze({ heightScale: 33, minimumRatio: 0.23 });
export function groundEffectFactor(wingHeight, span) {
  const h = Math.max(0, wingHeight) / span;
  const ratio = GROUND_EFFECT.heightScale * (h * Math.sqrt(h)); // (h/b)^(3/2)
  return (GROUND_EFFECT.minimumRatio + ratio) / (1 + ratio);
}

const DRAG = Object.freeze({ variableAreaFraction: 0.7, fixedAreaFraction: 0.3, postStallFactor: 1.25 });

// Body axes are forward, right, down. Derivatives use degrees for beta and rudder,
// and nondimensional roll and yaw rates p*b/(2V) and r*b/(2V).
const SIDE = Object.freeze({ beta: -0.005465, roll: -0.541162, yaw: 0.170132, rudder: 0.002134 });
const ROLL = Object.freeze({ beta: -0.004723, roll: -0.794553, yaw: 0.203250, rudder: 0.000044 });
const YAW = Object.freeze({ beta: -0.000285, roll: -0.100557, yaw: -0.007178, rudder: -0.000305 });

export function releaseState(launch, release, pilot, profile = aircraftProfile(), attitude = {}) {
  const pitchDeg = release ? (attitude.pitchDeg ?? LAUNCH.pitchDeg) : LAUNCH.deckDeg;
  const pitchRateDeg = release ? (attitude.pitchRateDeg ?? profile.releasePitchRateDeg) : 0;
  if (!Number.isFinite(pitchDeg) || !Number.isFinite(pitchRateDeg)) throw new RangeError('Release attitude must be finite.');
  // QX has no measured release velocity. Carry its ramp velocity through the edge.
  const flightPath = release
    ? (profile.releasePathDeg == null ? -Math.asin(launch.dropStep) : profile.releasePathDeg * RADIANS_PER_DEGREE)
    : LAUNCH.deckDeg * RADIANS_PER_DEGREE;
  return {
    pathLength: 0, height: launch.edgeHeight + (launch.releaseHeightOffset ?? 0) + CG_HEIGHT + profile.deckClearance,
    u: launch.speed * Math.cos(flightPath), w: launch.speed * Math.sin(flightPath),
    pitch: pitchDeg * RADIANS_PER_DEGREE, q: pitchRateDeg * RADIANS_PER_DEGREE, elevatorDeg: 0,
    bodyShift: pilot ? bodyShiftFromCg(profile.releaseCgShift, profile) : 0,
    leftTip: 0, rightTip: 0, leftTipRate: 0, rightTipRate: 0,
    bank: 0, heading: launch.heading, right: (launch.releaseRightOffset ?? 0) + (profile.releaseWheelAft ?? 0) * Math.sin(launch.heading),
    forward: (launch.releaseForwardOffset ?? 0) + (profile.releaseWheelAft ?? 0) * Math.cos(launch.heading), v: 0, p: 0, r: 0,
  };
}

function lateralLoads(beta, rudderRightDeg, rollRate, yawRate, speed, span, pressureArea, rudderScales) {
  const rateScale = speed ? span / (2 * speed) : 0;
  const p = rollRate * rateScale, r = yawRate * rateScale;
  const dr = -rudderRightDeg; // TORICA maps right-hand input to negative dr.
  const coefficient = (axis, scale) => axis.beta * beta + axis.roll * p + axis.yaw * r + axis.rudder * dr * scale;
  return {
    side: pressureArea * coefficient(SIDE, rudderScales.force),
    roll: pressureArea * span * coefficient(ROLL, rudderScales.force),
    yaw: pressureArea * span * coefficient(YAW, rudderScales.yaw),
  };
}

export function aircraftDynamics(design, launch, options) {
  const { referenceControl, weather, wind, waveFlow, gustOffset = 0 } = options;
  const experiment = options.releaseExperiment;
  const prescribedCourse = referenceControl && !experiment?.freeLateral;
  const { span, incidence } = design;
  const profile = aircraftProfile(options.aircraftId ?? design.aircraftId);
  const { efficiency, chord, tailArm, tailArea, pitchInertia, rollInertia, yawInertia } = profile;
  const airDensity = flightDensity(weather, gustOffset, profile.airDensity);
  const area = profile.area * span / profile.design.span;
  const wingMountHeight = design.wingMountHeight ?? profile.wingHeight;
  if (!Number.isFinite(wingMountHeight)) throw new RangeError('Wing height must be finite.');
  const effectiveSpan = span * (profile.span / profile.design.span);
  const aspectRatio = effectiveSpan ** 2 / area;
  // Transfer the trainer's rudder derivatives by fin area and yaw moment arm;
  // QX uses a hinged rudder on a fixed fin. Its flap effectiveness is estimated.
  const trainer = aircraftProfile();
  const finRatio = (profile.finArea / profile.area) / (trainer.finArea / trainer.area);
  const rudderForceScale = profile.rudderEffectiveness * finRatio;
  const rudderScales = { force: rudderForceScale,
    yaw: rudderForceScale * ((profile.finArm / profile.span) / (trainer.finArm / trainer.span)) };
  const resolveWingGust = (!referenceControl || waveFlow) && Boolean(WEATHER[weather].field);
  // Centroid of a semi-elliptical span load, measured from the aircraft centreline.
  const halfWingArm = effectiveSpan * 2 / (3 * Math.PI);
  const halfPatch = sign => ({ chord, width: effectiveSpan / 2, offset: sign * (effectiveSpan / 4 - halfWingArm) });
  const leftPatch = halfPatch(-1), rightPatch = halfPatch(1);
  const wingSlope = (profile.wingLiftSlopePerDegree / RADIANS_PER_DEGREE)
    * (1 + 2 / (efficiency * profile.aspectRatio)) / (1 + 2 / (efficiency * aspectRatio));
  const tailSlope = profile.tailLiftSlopePerDegree / RADIANS_PER_DEGREE;
  // Reference wing and tail lift coefficients trim the baseline at its design cruise.
  const baseCL = profile.mass * GRAVITY / (0.5 * profile.airDensity * profile.cruiseSpeed ** 2 * profile.area);
  const tailCL0 = (profile.wingMomentCoefficient + baseCL * profile.wingMomentArmChords)
    / (profile.referenceTailVolume + tailArea / profile.area * profile.wingMomentArmChords);
  const wingCL0 = baseCL - tailCL0 * tailArea / profile.area;
  const parasite = profile.dragCoefficient * (DRAG.variableAreaFraction * area + DRAG.fixedAreaFraction * profile.area);
  const windRiseLength = wind ? WIND_RISE_METRES.current : WIND_RISE_METRES.previous;
  const launchCos = Math.cos(launch.heading), launchSin = Math.sin(launch.heading);

  function location(state) {
    if (!prescribedCourse) return { right: state.right + launch.edgeRight, forward: state.forward + launch.edgeForward, heading: state.heading };
    const course = courseAt(state.pathLength);
    return { right: launch.edgeRight + course.right * launchCos + course.forward * launchSin,
      forward: launch.edgeForward + course.forward * launchCos - course.right * launchSin,
      heading: launch.heading + course.heading };
  }
  function airflow(state, time, position = location(state), localWind, axes = attitude(state), patch) {
    const { pathLength, u, w, v } = state;
    // The reference path turns without integrating the body's yaw. Its
    // off-centre stations must inherit the path heading too.
    const frame = prescribedCourse && position.heading !== undefined
      ? { ...axes, ch: Math.cos(position.heading), sh: Math.sin(position.heading) } : axes;
    const wind = windAt(weather, { ...position, pathLength, height: position.height ?? state.height,
      gustOffset, waveFlow, axes: frame, patch }, time, windRiseLength);
    // Fixed wind cards are in platform axes, including on the prescribed reference track.
    // The historical scalar wind scenario is the calibrated longitudinal component.
    const followCourse = prescribedCourse && wind.crosswind !== undefined;
    const headingCos = followCourse ? frame.ch : axes.ch;
    const headingSin = followCourse ? frame.sh : axes.sh;
    const crosswind = wind.crosswind ?? 0;
    const headwind = wind.headwind * headingCos + crosswind * headingSin + (localWind?.headwind ?? 0);
    const updraft = wind.updraft + (localWind?.updraft ?? 0);
    const airU = u + headwind, airW = w - updraft;
    const airV = prescribedCourse && wind.crosswind === undefined ? 0 : v - wind.headwind * headingSin + crosswind * headingCos;
    const speed = Math.hypot(airU, airW, airV);
    const { cp, sp, cb, sb } = axes;
    const down = sp * airU - cp * airW;
    const beta = Math.atan2(cb * airV + sb * down, speed) / RADIANS_PER_DEGREE;
    const axialSpeed = cp * airU + sp * airW;
    const downSpeed = cb * down - sb * airV;
    const alpha = Math.atan2(downSpeed, axialSpeed);
    return { speed, alpha, beta, effectiveLevel: wind.effectiveLevel ?? 0, axialSpeed, downSpeed, airU, airW, cp, sp, cb, sb, ch: frame.ch, sh: frame.sh, headwind, crosswind: airV - v, updraft };
  }

  // One bending mode per half-wing, sampled at its lift centroid.
  const bendAtLoadCentre = wingBendShape(profile.design.aircraftId ?? 'ryukai', 4 / (3 * Math.PI));
  const referenceHalfLift = .25 * profile.airDensity * profile.cruiseSpeed ** 2 * profile.area * wingCL0;
  const rigidWing = options.rigidWing ?? false;

  function wingLoads(state, time, air, leftSupport, rightSupport) {
    const { height } = state;
    const { speed, alpha, cp, sp, cb, sb, ch, sh } = air;
    const wingHeight = height + wingMountHeight - CG_HEIGHT;
    const wingAngle = wingCL0 / wingSlope + alpha + (incidence - profile.design.incidence) * RADIANS_PER_DEGREE;
    const centre = resolveWingGust || experiment?.wingWindAt ? location(state) : null;
    const wingRight = ch * cb + sh * sp * sb, wingForward = -sh * cb + ch * sp * sb;

    function halfLoad(arm, tip, tipRate) {
      const bend = rigidWing ? 0 : bendAtLoadCentre * tip;
      const localHeight = wingHeight - arm * cp * sb + bend * cp * cb;
      const local = centre ? airflow(state, time, {
        right: centre.right + arm * wingRight + bend * (ch * sb - sh * sp * cb),
        forward: centre.forward + arm * wingForward - bend * (sh * sb + ch * sp * cb),
        height: localHeight,
      }, experiment?.wingWindAt?.(time, arm < 0 ? 'left' : 'right'), air, arm < 0 ? leftPatch : rightPatch) : air;
      // The right wing moves down during positive roll. Upward elastic motion
      // opposes that incidence change. Both act on the load carried by the spar.
      const baseAngle = wingAngle + local.alpha - alpha;
      const rollAngle = rigidWing ? 0 : Math.atan2(state.p * arm, local.speed);
      const angle = baseAngle + rollAngle
        - (rigidWing ? 0 : Math.atan2(bendAtLoadCentre * tipRate, local.speed));
      const pressureArea = .25 * airDensity * local.speed ** 2 * area;
      const cl = liftCoefficient(angle, wingSlope, profile.maxLiftCoefficient);
      const rigidRollLift = rollAngle === 0 ? 0 : pressureArea
        * (liftCoefficient(baseAngle + rollAngle, wingSlope, profile.maxLiftCoefficient)
          - liftCoefficient(baseAngle, wingSlope, profile.maxLiftCoefficient));
      return { lift: pressureArea * cl, rigidRollLift,
        slope: Math.abs(angle * wingSlope) < profile.maxLiftCoefficient ? pressureArea * wingSlope : 0,
        ground: groundEffectFactor((rigidWing ? wingHeight : localHeight) - local.effectiveLevel, effectiveSpan) };
    }
    const left = halfLoad(-halfWingArm, state.leftTip, state.leftTipRate);
    const right = halfLoad(halfWingArm, state.rightTip, state.rightTipRate);
    const structure = rigidWing ? null : solveWingStructure(profile, span, {
      leftSupport, rightSupport, supportStation: experiment?.supportStation,
      supportAcceleration: time >= 0 ? (leftSupport + rightSupport) / profile.mass : 0,
      leftLift: left.lift, rightLift: right.lift, leftLiftSlope: left.slope, rightLiftSlope: right.slope, referenceHalfLift,
      leftTip: state.leftTip, rightTip: state.rightTip, leftTipRate: state.leftTipRate, rightTipRate: state.rightTipRate,
    });
    const leftForce = structure?.leftLift ?? left.lift;
    const rightForce = structure?.rightLift ?? right.lift;
    const groundFactor = (left.ground + right.ground) / 2;
    // The trainer's Cl_p already supplies the rigid roll-rate moment. Remove
    // its strip estimate with the same geometric arm as the structural solve.
    const rigidRollMoment = (left.rigidRollLift - right.rigidRollLift) * span * 2 / (3 * Math.PI);
    const roll = structure ? structure.rollMoment - rigidRollMoment : (leftForce - rightForce) * halfWingArm;
    return { structure, wingLift: leftForce + rightForce, gustRoll: roll * Math.cos(alpha), groundFactor, wingAngle };
  }

  function loadsAt(state, time) {
    const air = airflow(state, time);
    const left = experiment?.handForceAt?.(time, 'left') ?? 0;
    const right = experiment?.handForceAt?.(time, 'right') ?? 0;
    const normal = air.cp * air.cb;
    return { air, handForce: left + right, handDifference: left - right,
      ...wingLoads(state, time, air, left * normal, right * normal) };
  }

  function rates(state, time, pilotInput, turnInput, loads = loadsAt(state, time)) {
    // u, v are horizontal ground velocities along/across heading, w is vertical up.
    // p, q, r are body roll, pitch and yaw rates in radians per second.
    const { u, w, q, bodyShift, p, r } = state;
    const { speed, alpha, beta, airU, airW, cp, sp, cb, sb } = loads.air;
    const { wingLift, gustRoll, groundFactor, wingAngle, structure } = loads;
    const pressure = 0.5 * airDensity * speed ** 2;
    const cl = rigidWing ? liftCoefficient(wingAngle, wingSlope, profile.maxLiftCoefficient) : pressure ? wingLift / (pressure * area) : 0;
    const downwash = (wingCL0 - groundFactor * cl) / (Math.PI * efficiency * aspectRatio);
    const elevatorAngle = state.elevatorDeg * RADIANS_PER_DEGREE;
    // Sample the flow at the horizontal stabilizer. Keep the CG wind
    // axes for force projection. horizontalTailLoad adds q × arm once.
    let tailAir = loads.air;
    if (resolveWingGust) {
      const centre = location(state);
      const tail = airflow(state, time, {
        right: centre.right - tailArm * cp * loads.air.sh,
        forward: centre.forward - tailArm * cp * loads.air.ch,
        height: state.height - tailArm * sp,
      }, undefined, loads.air);
      tailAir = { axialSpeed: tail.axialSpeed, downSpeed: tail.downSpeed, alpha };
    }
    const tailUp = experiment?.tailUpdraftAt?.(state.pathLength - tailArm * cp) ?? 0;
    if (tailUp) tailAir = { alpha, axialSpeed: tailAir.axialSpeed - sp * tailUp,
      downSpeed: tailAir.downSpeed + cb * cp * tailUp };
    const tail = horizontalTailLoad(tailAir, q, tailArm, airDensity, tailArea, tailSlope,
      tailCL0 / tailSlope + downwash - elevatorAngle * profile.elevatorEffectiveness, profile.maxLiftCoefficient);
    const bendRates = {
      leftTip: state.leftTipRate, rightTip: state.rightTipRate,
      leftTipRate: structure?.leftTipAcceleration ?? 0,
      rightTipRate: structure?.rightTipAcceleration ?? 0,
    };
    const lift = wingLift + tail.lift;
    const wingStall = Math.max(0, Math.abs(wingAngle) - profile.maxLiftCoefficient / wingSlope);
    const inducedDrag = pressure ? groundFactor * (lift / (pressure * area)) ** 2 / (Math.PI * aspectRatio * efficiency) : 0;
    const drag = tail.drag + pressure * (parasite + area * (inducedDrag + DRAG.postStallFactor * Math.sin(wingStall) ** 2));
    // Project the aerodynamic force onto the normal to the body-axis CG lever.
    const upwardNormal = lift * Math.cos(alpha) + drag * Math.sin(alpha);
    const { handForce, handDifference } = loads;
    const handLever = handForce ? experiment.handArm + cgShiftFromBody(bodyShift, profile) : 0;
    const differentialMoment = handDifference * (experiment?.supportStation ?? 0);
    const handMoment = handForce * handLever * cp * cb;
    const moment = handMoment + profile.wingMomentCoefficient * pressure * area * chord
      + wingLift * profile.wingMomentArmChords * chord - tailArm * tail.upwardNormal + upwardNormal * cgShiftFromBody(bodyShift, profile);
    const shiftRate = weightShiftRate(state, time, speed, pilotInput, Math.max(0, state.height - CG_HEIGHT), options);
    if (prescribedCourse) {
      // Pressure uses the complete airspeed. Lift and drag rotate in the pitch plane.
      const pitchPlaneSpeed = Math.hypot(airU, airW);
      const inverseMomentum = pitchPlaneSpeed ? 1 / (pitchPlaneSpeed * profile.mass) : 0;
      return {
        ...bendRates, pathLength: u, height: w, u: (-drag * airU - lift * airW) * inverseMomentum,
        w: (lift * airU - drag * airW) * inverseMomentum + handForce / profile.mass - GRAVITY, pitch: q, q: moment / pitchInertia,
        bodyShift: shiftRate, bank: 0, heading: 0, right: u * launchSin, forward: u * launchCos, v: 0, p: 0, r: 0,
      };
    }

    const lateral = lateralLoads(beta, turnInput * profile.rudderLimitDeg, p, r, speed, effectiveSpan, pressure * area, rudderScales);
    const axial = lift * Math.sin(alpha) - drag * Math.cos(alpha);
    const normal = -lift * Math.cos(alpha) - drag * Math.sin(alpha);
    return {
      ...bodyMotion(state, loads.air, profile.mass, { x: axial, y: lateral.side, z: normal, up: handForce }),
      ...bendRates, bodyShift: shiftRate,
      q: (moment + (yawInertia - rollInertia) * r * p) / pitchInertia,
      p: (lateral.roll + gustRoll + differentialMoment * cb * cp + (pitchInertia - yawInertia) * q * r) / rollInertia,
      r: (lateral.yaw + differentialMoment * sp - handForce * handLever * cp * sb + (rollInertia - pitchInertia) * p * q) / yawInertia,
    };
  }
  return { airflow, rates, location, loadsAt, prescribedCourse };
}
