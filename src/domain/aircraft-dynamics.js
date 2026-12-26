import { clamp } from './simulation.js';
import { boomCompliance } from './tail-boom.js';
import { torsoFraction, boardingReaction, boardingLegs } from './trainer-pilot.js';
import { trainerPolar } from './trainer-polar.js';
import { attitude, bodyMotion } from './body-motion.js';
import { flightDensity } from './atmosphere.js';
import { horizontalTailLoad, liftCoefficient } from './aerodynamic-lift.js';
import { aircraftProfile } from './aircraft-profiles.js';
import { LAUNCH } from './launch.js';
import { bodyShiftFromCg, cgShiftFromBody, manualBodyRate, pilotInertia, PILOT_SHIFT, weightShiftRate } from './pilot-shift.js';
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
  const motion = release ? launch.releaseMotion : undefined;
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
    elevatorDeg: 0,
    bodyShift: pilot && !profile.trainer ? bodyShiftFromCg(profile.releaseCgShift, profile) : 0,
    leftTip: 0, rightTip: 0, leftTipRate: 0, rightTipRate: 0,
    bank: 0, heading: launch.heading, right: (launch.releaseRightOffset ?? 0) + (profile.releaseWheelAft ?? 0) * Math.sin(launch.heading),
    forward: (launch.releaseForwardOffset ?? 0) + (profile.releaseWheelAft ?? 0) * Math.cos(launch.heading), v: 0, p: 0, r: 0,
    ...motion,
    pitch: motion && attitude.pitchDeg == null ? motion.pitch : pitchDeg * RADIANS_PER_DEGREE,
    q: motion && attitude.pitchRateDeg == null ? motion.q : pitchRateDeg * RADIANS_PER_DEGREE,
  };
}

function lateralLoads(beta, rudderRightDeg, rollRate, yawRate, speed, span, pressureArea, rudderScales) {
  const rateScale = speed ? span / (2 * speed) : 0;
  const p = rollRate * rateScale, r = yawRate * rateScale;
  const dr = -rudderRightDeg; // TORICA maps right-hand input to negative dr.
  const coefficient = (axis, scale) => axis.beta * beta + axis.roll * p + axis.yaw * r + axis.rudder * dr * scale;
  return {
    side: pressureArea * coefficient(SIDE, rudderScales.force),
    roll: pressureArea * span * (coefficient(ROLL, rudderScales.force) + (rudderScales.dihedral ?? 0)*beta),
    yaw: pressureArea * span * coefficient(YAW, rudderScales.yaw),
  };
}

function referenceTrim(ref, useGeometry = false) {
  const volume = useGeometry ? ref.tailArea * ref.tailArm / (ref.area * ref.chord) : ref.referenceTailVolume;
  const baseCL = ref.mass * GRAVITY / (0.5 * ref.airDensity * ref.cruiseSpeed ** 2 * ref.area);
  const tailCL0 = (ref.wingMomentCoefficient + baseCL * ref.wingMomentArmChords)
    / (volume + ref.tailArea / ref.area * ref.wingMomentArmChords);
  const wingCL0 = baseCL - tailCL0 * ref.tailArea / ref.area;
  const referenceHalfLift = .25 * ref.airDensity * ref.cruiseSpeed ** 2 * ref.area * wingCL0;
  return { wingCL0, tailCL0, referenceHalfLift };
}

function liftGeometry(profile, span) {
  const { efficiency } = profile;
  const area = profile.area * span / profile.design.span;
  const effectiveSpan = span * (profile.span / profile.design.span);
  const aspectRatio = effectiveSpan ** 2 / area;
  const wingSlope = (profile.wingLiftSlopePerDegree / RADIANS_PER_DEGREE)
    * (1 + 2 / (efficiency * profile.aspectRatio)) / (1 + 2 / (efficiency * aspectRatio));
  const tailSlope = profile.tailLiftSlopePerDegree / RADIANS_PER_DEGREE *
    (profile.trainer ? (1+2/6) / (1+2/(6*profile.tailScale)) : 1);
  return { area, effectiveSpan, aspectRatio, wingSlope, tailSlope };
}

// Static 1 g loading at the selected design speed. Balance lift and
// pitching moments for the new CG, retaining the drawing's trim datum.
export function designLoads(profile) {
  const ref = profile.reference;
  const { referenceHalfLift } = referenceTrim(ref,true);
  const { area } = liftGeometry(profile, profile.trainer.span);
  const speed = profile.trainer.designSpeed;
  const pressure = .5 * ref.airDensity * speed**2;
  const moment = pressure * area * profile.chord * profile.wingMomentCoefficient;
  const arm = profile.tailArm;
  const lift = (profile.mass * GRAVITY * arm - moment) /
    (2 * (arm + profile.wingMomentArmChords * profile.chord));
  const wing = solveWingStructure(profile, profile.trainer.span, {
    leftLift: lift, rightLift: lift, normalAcceleration: GRAVITY, referenceHalfLift,
  });
  // NP is the CG station where dM/dα vanishes. Use the same forces as
  // flight (including elastic twist), away from ground effect at cruise.
  const probe = trainerStaticProbe(profile);
  const up = probe(speed, 1e-5), down = probe(speed, -1e-5);
  const margin = -100 * (up.moment-down.moment) / ((up.upwardNormal-down.upwardNormal)*profile.chord);
  const cgPercent = 35 - 100 * profile.wingAft / profile.chord;
  return { wing, wingLoading:profile.mass/area, cgPercent, npPercent:cgPercent + margin, margin,
    aftCgPercent:cgPercent + 100 * cgShiftFromBody(PILOT_SHIFT.maxBodyTravel,profile) / profile.chord,
    releaseCgPercent:cgPercent + 100 * profile.releaseCgShift / profile.chord,
    stallSpeed: levelStallSpeed(profile) };
}

// A 1 g reference only. Actual stall is based on each wing's angle of attack.
export function levelStallSpeed(profile) {
  const area=profile.area*(profile.trainer ? profile.trainer.span/profile.design.span : 1);
  const arm=profile.tailArm;
  const maxTotalCL = profile.maxLiftCoefficient * (1 + profile.wingMomentArmChords * profile.chord / arm)
    + profile.wingMomentCoefficient * profile.chord / arm;
  return Math.sqrt(2 * profile.mass * GRAVITY / (profile.airDensity * area * maxTotalCL));
}

// Steady, straight, wings-level test at zero pitch rate. Speed is airspeed,
// alpha is body angle of attack in radians, shift is pilot displacement in m.
export function trainerStaticProbe(profile) {
  const launch = { heading:0, edgeHeight:10, speed:profile.cruiseSpeed };
  const model = aircraftDynamics(profile.trainer, launch, { weather:'calm' });
  const state = releaseState(launch,true,false,profile,{pitchRateDeg:0});
  return (speed,alpha,shift=0) => {
    Object.assign(state,{ u:speed, w:0, pitch:alpha, bodyShift:shift });
    const loads = model.loadsAt(state,0);
    loads.groundFactor = 1;
    return { ...model.longitudinal(state,0,loads), stallExcess:loads.stallExcess };
  };
}

export function aircraftDynamics(design, launch, options) {
  const { referenceControl, weather, wind, waveFlow, gustOffset = 0 } = options;
  const experiment = options.releaseExperiment;
  const trialWind = options.trialWind ?? launch.trialWind;
  const prescribedCourse = referenceControl && !experiment?.freeLateral && (options.aircraftId ?? design.aircraftId) !== 'custom';
  const { span, incidence } = design;
  const profile = aircraftProfile(options.aircraftId ?? design.aircraftId, design);
  const { efficiency, chord, tailArm, tailArea, pitchInertia, rollInertia, yawInertia } = profile;
  const airDensity = flightDensity(weather, gustOffset, profile.airDensity);
  const { area, effectiveSpan, aspectRatio, wingSlope, tailSlope } = liftGeometry(profile, span);
  // Positive incidence raises the leading edge relative to the stock tail.
  // The baseline tail setting remains in tailCL0, even when the wing moves.
  const tailSetting = (profile.trainer?.tailIncidence ?? 0) * RADIANS_PER_DEGREE;
  const wingAft = profile.trainer ? -profile.wingMomentArmChords * chord : 0;
  const wingMountHeight = design.wingMountHeight ?? profile.wingHeight;
  if (!Number.isFinite(wingMountHeight)) throw new RangeError('Wing height must be finite.');
  // Transfer the trainer's rudder derivatives by fin area and yaw moment arm;
  // QX uses a hinged rudder on a fixed fin. Its flap effectiveness is estimated.
  const trainer = aircraftProfile();
  const finRatio = (profile.finArea / (profile.trainer ? area : profile.area)) / (trainer.finArea / trainer.area);
  const rudderForceScale = profile.rudderEffectiveness * finRatio;
  const rudderScales = { force: rudderForceScale,
    yaw: rudderForceScale * ((profile.finArm / (profile.trainer ? effectiveSpan : profile.span)) / (trainer.finArm / trainer.span)) };
  if (profile.trainer) {
    // Integrate the sideslip-induced lift difference on each outer panel.
    // Linear lift slope per degree, chord weighted by spanwise lever arm.
    const { angle, joint } = profile.trainer;
    const j = joint/100;
    const moment = .93*(1-j*j)/2 - .648*(1-j**4)/4;
    const outer = profile.wingLiftSlopePerDegree * Math.sin(angle*RADIANS_PER_DEGREE) * moment/(2*.714);
    // Retain a residual for the high wing and elastic dihedral.
    rudderScales.dihedral = -.00235 - outer - ROLL.beta;
  }
  const resolveWingGust = (!referenceControl || waveFlow) && Boolean(WEATHER[weather].field || trialWind);
  // Centroid of a semi-elliptical span load, measured from the aircraft centreline.
  const halfWingArm = effectiveSpan * 2 / (3 * Math.PI);
  const halfPatch = sign => ({ chord, width: effectiveSpan / 2, offset: sign * (effectiveSpan / 4 - halfWingArm) });
  const leftPatch = halfPatch(-1), rightPatch = halfPatch(1);
  // Reference wing and tail lift coefficients trim the baseline at its design cruise.
  // Keep the same airfoil and tail setting when the builder moves the CG.
  // Re-trimming here would silently cancel the player's balance adjustment.
  const ref = profile.reference ?? profile;
  const { wingCL0, tailCL0, referenceHalfLift } = referenceTrim(ref,!!profile.trainer);
  const boom=profile.trainer ? boomCompliance(profile,options.boomModulus) : null;
  // Effective dynamic pressure in the wing/body wake. Preserve the
  // reference 1g tail load while applying the loss to the entire polar.
  const tailEfficiency=profile.trainer ? .90 : 1;
  const datumTail=.5*ref.airDensity*ref.cruiseSpeed**2*ref.tailArea*tailCL0;
  const parasite = profile.dragCoefficient * (DRAG.variableAreaFraction * area + DRAG.fixedAreaFraction * profile.area)
    + (profile.trainer ? .009*(tailArea-ref.tailArea) + .003*profile.boomDelta : 0);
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
    const wind = trialWind ? trialWind(position) : windAt(weather, { ...position, pathLength, height: position.height ?? state.height,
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

  const rigidWing = options.rigidWing ?? false;

  function wingLoads(state, time, air, leftSupport, rightSupport, support) {
    const { height } = state;
    const { speed, alpha, cp, sp, cb, sb, ch, sh } = air;
    const wingHeight = height + wingMountHeight - CG_HEIGHT - wingAft * sp;
    const wingAngle = wingCL0 / wingSlope + alpha + (incidence - profile.design.incidence) * RADIANS_PER_DEGREE;
    const centre = resolveWingGust || experiment?.wingWindAt ? location(state) : null;
    const wingRight = ch * cb + sh * sp * sb, wingForward = -sh * cb + ch * sp * sb;

    function halfLoad(arm, tip, tipRate) {
      const bend = rigidWing ? 0 : bendAtLoadCentre * tip;
      const localHeight = wingHeight - arm * cp * sb + bend * cp * cb;
      const local = centre ? airflow(state, time, {
        right: centre.right - wingAft * cp * sh + arm * wingRight + bend * (ch * sb - sh * sp * cb),
        forward: centre.forward - wingAft * cp * ch + arm * wingForward - bend * (sh * sb + ch * sp * cb),
        height: localHeight,
      }, experiment?.wingWindAt?.(time, arm < 0 ? 'left' : 'right'), air, arm < 0 ? leftPatch : rightPatch) : air;
      // The right wing moves down during positive roll. Upward elastic motion
      // opposes that incidence change. Both act on the load carried by the spar.
      const armFromCg = profile.trainer ? wingAft - cgShiftFromBody(state.bodyShift, profile, state.boardingTime) : 0;
      const stationAlpha = armFromCg ? Math.atan2(local.downSpeed + state.q * armFromCg, local.axialSpeed) : local.alpha;
      const baseAngle = wingAngle + stationAlpha - alpha;
      const rollAngle = rigidWing ? 0 : Math.atan2(state.p * arm, local.speed);
      const angle = baseAngle + rollAngle
        - (rigidWing ? 0 : Math.atan2(bendAtLoadCentre * tipRate, local.speed));
      const pressureArea = .25 * airDensity * local.speed ** 2 * area;
      const polar = profile.trainer ? twist => {
        const {cl,extraCd,excess} = trainerPolar(angle + twist,wingSlope,profile.maxLiftCoefficient);
        return {lift:pressureArea*cl, drag:pressureArea*extraCd, excess};
      } : undefined;
      const section = polar?.(0);
      const lift = a => profile.trainer ? trainerPolar(a,wingSlope,profile.maxLiftCoefficient).cl
        : liftCoefficient(a, wingSlope, profile.maxLiftCoefficient);
      const rigidRollLift = rollAngle === 0 ? 0 : pressureArea
        * (lift(baseAngle + rollAngle) - lift(baseAngle));
      return { angle, lift: section?.lift ?? pressureArea * lift(angle), rigidRollLift, polar, section,
        slope: Math.abs(angle * wingSlope) < profile.maxLiftCoefficient ? pressureArea * wingSlope : 0,
        ground: groundEffectFactor((rigidWing ? wingHeight : localHeight) - local.effectiveLevel, effectiveSpan) };
    }
    const left = halfLoad(-halfWingArm, state.leftTip, state.leftTipRate);
    const right = halfLoad(halfWingArm, state.rightTip, state.rightTipRate);
    const structure = rigidWing ? null : solveWingStructure(profile, span, {
      leftPolar:left.polar, rightPolar:right.polar,
      leftSupport, rightSupport, supportStation: support?.station ?? experiment?.supportStation,
      normalAcceleration: support?.normalAcceleration,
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
    const a = structure?.leftSection ?? left.section, b = structure?.rightSection ?? right.section;
    // Report the first half-wing to reach its lift peak, in radians.
    // Stock wings switch slope at CLmax before the elastic correction.
    const stallExcess = a ? Math.max(a.excess,b.excess)
      : Math.max(Math.abs(left.angle),Math.abs(right.angle)) - profile.maxLiftCoefficient / wingSlope;
    return { stallExcess, ...(a && { profileDrag:a.drag+b.drag }),
      structure, wingLift: leftForce + rightForce, gustRoll: roll * Math.cos(alpha), groundFactor, wingAngle };
  }

  function rampLoads(state, time, support) {
    const air = airflow(state, time);
    const left = experiment?.handForceAt?.(time, 'left') ?? 0;
    const right = experiment?.handForceAt?.(time, 'right') ?? 0;
    const normal = air.cp * air.cb;
    return { air, handForce: left + right, handDifference: left - right,
      ...wingLoads(state, time, air, support?.left ?? left * normal, support?.right ?? right * normal, support) };
  }

  // Shared flight callers may pass rudder and power as extra arguments.
  const loadsAt = (state,time) => rampLoads(state,time);

  function longitudinal(state,time,loads) {
    const { q, bodyShift } = state;
    const { speed, alpha, cp, sp, cb } = loads.air;
    const { wingLift, groundFactor, wingAngle } = loads;
    const pressure = 0.5 * airDensity * speed ** 2;
    const cl = rigidWing && !profile.trainer ? liftCoefficient(wingAngle, wingSlope, profile.maxLiftCoefficient) : pressure ? wingLift / (pressure * area) : 0;
    // Keep the original trim datum. Convect the induced angle over the
    // wing AC to tail AC distance, in two equal transport cells. A static
    // probe without a wake history evaluates the settled angle directly.
    const induced = groundFactor * cl / (Math.PI * efficiency * aspectRatio);
    const downwash = profile.trainer
      ? wingCL0 / (Math.PI * efficiency * aspectRatio) - (state.downwash ?? induced)
      : (wingCL0 - groundFactor * cl) / (Math.PI * efficiency * aspectRatio);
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
    const shift = cgShiftFromBody(bodyShift, profile, state.boardingTime);
    const tailFromCg = profile.trainer ? tailArm - shift : tailArm;
    // Incidence is referenced to the loaded, nominal 1g configuration.
    // Use the wing and tail normal load for the distributed inertia load.
    // On the deck the feet and wing carriers support the missing weight.
    const supported=state.boardingTime===undefined ? 0 : torsoFraction(state.boardingTime);
    const massRatio=boom ? (1-supported)*boom.effectiveMass/profile.mass : 0;
    const neutralLoad=boom ? datumTail+massRatio*(wingLift*Math.cos(alpha)-profile.mass*GRAVITY) : 0;
    const flex=boom?.anglePerNewton ?? 0;
    const tail = horizontalTailLoad(tailAir, q, tailFromCg, airDensity*tailEfficiency, tailArea, tailSlope,
      tailCL0 / (tailSlope*tailEfficiency) + tailSetting + downwash - elevatorAngle * profile.elevatorEffectiveness
        + flex*neutralLoad, profile.maxLiftCoefficient,flex*(1-massRatio));
    const boomAngle=flex*(neutralLoad-(1-massRatio)*tail.upwardNormal);
    const lift = wingLift + tail.lift;
    const wingStall = Math.max(0, Math.abs(wingAngle) - profile.maxLiftCoefficient / wingSlope);
    const inducedDrag = pressure ? groundFactor * (lift / (pressure * area)) ** 2 / (Math.PI * aspectRatio * efficiency) : 0;
    // The total-lift term already includes the tail as if it spanned the
    // main wing. Replace just its self-induced term with the short tail's.
    const tailPressure = profile.trainer ? .5 * airDensity * tailEfficiency * (tailAir.axialSpeed**2 + (tailAir.downSpeed + q*tailFromCg)**2) : 0;
    const tailDrag = tailPressure ? tail.lift**2 / (Math.PI * tailPressure)
      * (1 / (.85 * profile.trainer.tail**2) - tailEfficiency * groundFactor / (efficiency * effectiveSpan**2)) : 0;
    // Two exposed lower legs below the pod. The main polar already
    // contains the closed fuselage. Only add the projected exposed area.
    const exposed = state.boardingTime===undefined ? 0 : boardingLegs(state.boardingTime);
    const legDrag = pressure * 2 * .10 * profile.deckClearance * exposed;
    const drag = profile.trainer
      ? legDrag + tail.drag + tailDrag + pressure * (parasite + area * inducedDrag) + loads.profileDrag
      : tail.drag + pressure * (parasite + area * (inducedDrag + DRAG.postStallFactor * Math.sin(wingStall) ** 2));
    // Project the aerodynamic force onto the normal to the body-axis CG lever.
    const upwardNormal = lift * Math.cos(alpha) + drag * Math.sin(alpha);
    const tailNormal = tail.upwardNormal + tailDrag * Math.sin(alpha);
    const wingNormal = profile.trainer ? upwardNormal - tailNormal : wingLift;
    const { handForce } = loads;
    const handLever = handForce ? experiment.handArm + shift : 0;
    const handMoment = handForce * handLever * cp * cb;
    const moment = handMoment - legDrag * Math.cos(alpha) * (CG_HEIGHT+.5*profile.deckClearance) + profile.wingMomentCoefficient * pressure * area * chord
      + wingNormal * profile.wingMomentArmChords * chord - tailArm * tailNormal + upwardNormal * shift;
    return {lift,drag,upwardNormal,moment,handLever,induced,boomAngle};
  }

  function rates(state, time, pilotInput, turnInput, loads = loadsAt(state, time)) {
    const { u, w, q, p, r } = state;
    const { speed, alpha, beta, airU, airW, cp, sp, cb, sb } = loads.air;
    const { gustRoll, structure, handForce, handDifference } = loads;
    const {lift,drag,moment,handLever,induced} = longitudinal(state,time,loads);
    const pressure = 0.5 * airDensity * speed ** 2;
    const differentialMoment = handDifference * (experiment?.supportStation ?? 0);
    const bendRates = {
      leftTip: state.leftTipRate, rightTip: state.rightTipRate,
      leftTipRate: structure?.leftTipAcceleration ?? 0,
      rightTipRate: structure?.rightTipAcceleration ?? 0,
    };
    // The launch crew and seated pilot keep their grip during the deck run.
    const shiftRate = options.freezePilot ? 0 : profile.trainer ? manualBodyRate(state.bodyShift, pilotInput)
      : weightShiftRate(state, time, speed, pilotInput, Math.max(0, state.height - CG_HEIGHT), options);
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

    // d(I omega)/dt includes inertia change during manual weight shift.
    const moving = profile.trainer && pilotInertia(profile, state.bodyShift, shiftRate, state.boardingTime);
    const iy = moving ? moving.pitch : pitchInertia;
    const iz = moving ? moving.yaw : yawInertia;
    const inertiaRate = moving ? moving.rate : 0;
    const legTorque = moving ? boardingReaction(profile,state.boardingTime).rate : 0;
    const convection = 2*Math.max(0,loads.air.axialSpeed)/(tailArm-wingAft);
    const nearWake = state.nearWake ?? induced;
    const lateral = lateralLoads(beta, turnInput * profile.rudderLimitDeg, p, r, speed, effectiveSpan, pressure * area, rudderScales);
    const axial = lift * Math.sin(alpha) - drag * Math.cos(alpha);
    const normal = -lift * Math.cos(alpha) - drag * Math.sin(alpha);
    return {
      ...bodyMotion(state, loads.air, profile.mass, { x: axial, y: lateral.side, z: normal, up: handForce }),
      ...bendRates, bodyShift: shiftRate,
      ...(profile.trainer && {nearWake:(induced-nearWake)*convection,
        downwash:(nearWake-(state.downwash ?? induced))*convection}),
      q: (moment + (iz - rollInertia) * r * p - (inertiaRate + (moving?.verticalRate ?? 0)) * q - legTorque) / iy,
      p: (lateral.roll + gustRoll + differentialMoment * cb * cp + (iy - iz) * q * r) / rollInertia,
      r: (lateral.yaw + differentialMoment * sp - handForce * handLever * cp * sb + (rollInertia - iy) * p * q - inertiaRate * r) / iz,
    };
  }
  return { airflow, rates, location, loadsAt, rampLoads, longitudinal, prescribedCourse };
}
