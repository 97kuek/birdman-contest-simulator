import { attitude, bodyMotion } from './body-motion.js';
import { createWake, renAerodynamics } from './ren-aerodynamics.js';
import { flightDensity, scenarioClimate } from './atmosphere.js';
import { AIR_DENSITY, propellerModel } from './powered-cruise.js';
import { GRAVITY, RADIANS_PER_DEGREE } from './units.js';
import { flapCoverage, flapIncidence, flapMoment, flaperonDegrees } from './flaperon.js';
import { CG_HEIGHT, groundEffectFactor } from './aircraft-dynamics.js';
import { wingGripSpan } from './runway-support.js';
import { attachmentWind, gripBend, lineLoad, lineWindHeight } from './recovery-line.js';
import { sparAt, spanRatio, wingHinge, lineBend, renPanels, createRenWingModel, renLiftArm, cantileverSection, cantileverFraction } from './ren-wing.js';
import { recoverRenLoads } from './ren-spar.js';
import { renInertia } from './ren-inertia.js';
import { createTailWake, createSlipstream, rudderCorrection } from './ren-wake.js';
import { REN_TAIL, tailSection, inducedSlope } from './ren-tail.js';
import { diskSwirl } from './ren-swirl.js';
import { bladeWindModel } from './ren-blade-wind.js';
import { rotorGyro, shaftCoupling, coupledRotor } from './ren-rotor-motion.js';
import { sprintPostureRate, trialCgShift } from './ren-practice.js';
import { pedalPower, rotorAcceleration } from './ren-drive.js';
import { WEATHER, fieldWind, windAt } from './weather.js';

// Full fold adds an estimated drag area of 12% of planform per failed side.
const foldedFraction = renPanels.reduce((sum, panel) => sum + (panel.beyondWire ? panel.fraction : 0), 0);
const emptyWing = (recover) => ({
  forces: recover ? [] : null,
  height: 0, axial: 0, lift: 0, drag: 0, inducedDrag: 0, profileDrag: 0, x: 0, y: 0, z: 0, roll: 0, pitch: 0, yaw: 0, bending: 0, mode: 0,
});

export function wingFoldFraction(time, failure) {
  return Math.min(1, Math.max(0, (time - failure.time) / .25));
}

export function poweredFlightDynamics(profile, launch, weather, gustOffset, windField = windAt, isolation = {}) {
  const plane = profile.propulsion;
  const { waveFlow, omitGustResponse, omitWingSideflow } = isolation;
  const density = flightDensity(weather, gustOffset, AIR_DENSITY);
  const temperature = WEATHER[weather].field ? scenarioClimate(weather, gustOffset).celsius : undefined;
  const aero = renAerodynamics(plane, density, temperature, isolation.modes, isolation.separationLag);
  const tailWake = createTailWake(plane, aero.designCL, isolation);
  const rotor = propellerModel(plane, density);
  const location = state => ({ right: launch.edgeRight + state.right,
    forward: launch.edgeForward + state.forward, heading: state.heading });

  // Prescribed winds depend only on time and distance along the track.
  // Keep spatial sampling for the local field and all injected experiments.
  const field = windField === windAt && WEATHER[weather].field;
  const uniform = windField === windAt && !field;
  const oblique = !!launch.rotorMode;
  const coupled = coupledRotor(launch.rotorMode);
  const resolveSwirl = launch.rotorMode === 'swirl' && !isolation.legacySlipstream;
  const bladeWind = !isolation.uniformRotor && (!uniform || oblique) &&
    bladeWindModel(plane, density, { perStrip: oblique, resolveSwirl });
  const spanScale = spanRatio(plane);
  const wingModel = createRenWingModel(plane.mass, GRAVITY, spanScale, plane.cantilever);
  const foldedDragFactor = .12 / (plane.cantilever ? cantileverFraction : foldedFraction);
  for (const panel of aero.panels) {
    if (plane.cantilever) {
      const section = cantileverSection(renPanels[panel.index]);
      panel.flexArm = section.momentArm * spanScale;
      panel.foldable = section.fold;
    } else {
      panel.flexArm = panel.beyondWire;
      panel.foldable = panel.beyondWire ? 1 : 0;
    }
  }
  const apparentDensity = isolation.omitApparentMass ? 0 : density;
  const inertia = renInertia(profile, apparentDensity);
  const shaft = coupled && !isolation.ground && !isolation.omitShaftReaction && shaftCoupling(inertia);
  // Optional design-point experiment. The game never infers torsional
  // strength from the assumed rigidity used on the cruise test page.
  const torsion = isolation.createTorsion?.(aero.stations, inertia);
  const { horizontal, vertical } = REN_TAIL;
  const tailPatch = { chord: horizontal.area / horizontal.span, width: horizontal.span, offset: 0 };
  const flaps = profile.flaperon;
  for (const s of aero.stations) {
    const { start, end, chord, arm } = s.panel;
    s.leadingEdge = renLiftArm + .25 * chord;
    if (flaps) s.flapCoverage = flapCoverage(s.panel, plane.span / 2);
    if (waveFlow) {
      s.patch = { chord, width: end - start, offset: s.sign * ((start + end) / 2 - arm) };
      // Average the gust across the leading edge only. Chordwise penetration
      // is already represented by the gust history.
      s.edgePatch = { ...s.patch, chord: 0, verticalOnly: true };
    }
  }
  const finInduction = inducedSlope(vertical, isolation.finEfficiency);
  const elevator = tailSection(horizontal, density), rudder = tailSection(vertical, density, isolation.finEfficiency);
  const hubHeight = plane.shaftHeight;
  const slipstream = createSlipstream(plane, !oblique || isolation.legacySlipstream);
  const hubZ = CG_HEIGHT - hubHeight;
  const tailZ = CG_HEIGHT - horizontal.height, finZ = CG_HEIGHT - vertical.height;
  const ix = profile.rollInertia, iy = profile.pitchInertia, iz = profile.yawInertia;

  function aeroLoads(state, time, recover, rudderDeg) {
    const centre = { ...location(state), height: state.height, pathLength: state.pathLength, gustOffset };
    const axes = attitude(state);
    const { sh, ch, sb, cb, sp, cp } = axes;
    const seconds = time + (launch.windTimeOffset ?? 0);
    const sharedWind = uniform ? windAt(weather, centre, seconds) : null;

    // x,y,z and p,q,r are body-forward, right, down. Sample environmental wind
    // in world coordinates, then add the velocity of this rotating station.
    function stationWind(x, y, z, height, patch) {
      const offsetDown = y * sb + z * cb, side = y * cb - z * sb;
      const forward = x * cp + offsetDown * sp;
      const right = centre.right + side * ch + forward * sh;
      const ahead = centre.forward + forward * ch - side * sh;
      const position = { height, waveFlow, axes, patch, windSurface: launch.windSurface, heading: centre.heading,
        pathLength: centre.pathLength, gustOffset, right, forward: ahead };
      return field ? fieldWind(field, position, seconds) : windField(weather, position, seconds);
    }

    function stationFlow(x, y, z, axialOnly = false, patch) {
      const offsetDown = y * sb + z * cb;
      const height = centre.height + x * sp - offsetDown * cp;
      const wind = sharedWind ?? stationWind(x, y, z, height, patch);
      const cross = wind.crosswind ?? 0;
      const headwind = wind.headwind * ch + cross * sh;
      const along = state.u + headwind, up = state.w - wind.updraft;
      if (axialOnly) return along * cp + up * sp + state.q * hubZ;
      const across = state.v + cross * ch - wind.headwind * sh, down = along * sp - up * cp;
      return { height, effectiveLevel: wind.effectiveLevel ?? 0, headwind, updraft: wind.updraft, along, across, up,
        axial: along * cp + up * sp + state.q * z - state.r * y,
        side: across * cb + down * sb + state.r * x - state.p * z,
        down: down * cb - across * sb + state.p * y - state.q * x };
    }

    // Split off only the local vertical wind. Rate, bending and the
    // crosswind projected onto this inclined wing remain in the motion.
    function wingGust(s, flow, pitchFlow) {
      s.gustAngle = 0;
      s.edgeAngle = null; // No leading-edge approximation in reverse flow.
      if (!state.wake || omitGustResponse || s.axial <= 0) return;
      const stillAxial = s.axial + flow.updraft * sp;
      if (stillAxial <= 0) return;
      const edge = sharedWind ?? stationWind(s.leadingEdge, s.sign * s.panel.arm, -s.mount,
        flow.height + s.leadingEdge * sp, s.edgePatch);
      const edgeAxial = stillAxial - edge.updraft * sp;
      if (edgeAxial <= 0) return;
      s.edgeAngle = 0; // A gust that just ended still leaves a history.
      if (!edge.updraft && !flow.updraft) return;
      const projection = cp * (cb * s.cd + (omitWingSideflow ? 0 : s.sign * sb * s.sd));
      const stillNormal = s.normal + pitchFlow - flow.updraft * projection;
      const stillAngle = Math.atan2(stillNormal, stillAxial);
      s.gustAngle = s.alpha - stillAngle;
      s.edgeAngle = edge.updraft === flow.updraft ? s.gustAngle
        : Math.atan2(stillNormal + edge.updraft * projection, edgeAxial) - stillAngle;
    }

    const centreFlow = stationFlow(0, 0, 0);
    const { along, across, up, headwind, updraft, axial } = centreFlow;
    const horizontalSquared = along * along + across * across;
    const speed = Math.sqrt(horizontalSquared + up * up);
    const beta = Math.atan2(centreFlow.side, Math.sqrt(axial * axial + centreFlow.down ** 2));
    const pathAngle = Math.atan2(up, Math.sqrt(horizontalSquared));
    const bodyDrag = aero.bodyDrag(speed);
    // Each wing's section velocity includes both yaw and roll. The baseline
    // polar uses projected wing area, so preserve its level vertical lift.
    const wakeRate = state.wake && createWake(0, resolveSwirl);
    const leftAngle = flaps && flaperonDegrees(rudderDeg, -1, speed) * RADIANS_PER_DEGREE;
    const rightAngle = flaps && flaperonDegrees(rudderDeg, 1, speed) * RADIANS_PER_DEGREE;
    for (const s of aero.stations) {
      const { panel, sign } = s;
      const { arm, bend } = panel;
      const side = sign < 0 ? 'left' : 'right';
      const tip = (sign < 0 ? state.leftTip : state.rightTip) ?? 0;
      const tipRate = (sign < 0 ? state.leftTipRate : state.rightTipRate) ?? 0;
      const mount = panel.height - CG_HEIGHT + tip * bend;
      const flow = stationFlow(0, sign * arm, -mount, false, s.patch);
      const slope = panel.slope + panel.bendSlope * tip;
      const cd = 1 / Math.sqrt(1 + slope * slope), sd = slope * cd;
      const normal = (flow.down - tipRate * bend) * cd + (omitWingSideflow ? 0 : sign * flow.side * sd);
      const axial = isolation.omitWingYawSpeed ? flow.axial + state.r * sign * arm : flow.axial;
      const speed = Math.sqrt(axial * axial + normal * normal);
      s.mount = mount;
      s.axial = axial;
      s.normal = normal;
      s.cd = cd;
      s.sd = sd;
      s.speed = speed;
      // Circulatory incidence at 3/4 chord. Keep dynamic pressure and
      // the direction of the force at the wing reference station.
      const pitchFlow = state.q * (.5 * panel.chord - renLiftArm) * cd;
      s.alpha = Math.atan2(normal + pitchFlow, axial);
      wingGust(s, flow, pitchFlow);
      // The flap changes section camber, not the velocity vector. Feed
      // its incidence into the wake and induced drag before resolving lift.
      if (s.flapCoverage) {
        s.flapAngle = sign < 0 ? leftAngle : rightAngle;
        s.alpha += flapIncidence * s.flapAngle * s.flapCoverage;
      }
      s.height = flow.height;
      s.ground = isolation.omitGroundEffect ? 1 : groundEffectFactor(flow.height - flow.effectiveLevel, plane.span);
      const failure = isolation.failure;
      s.fold = panel.foldable && failure && (failure.side === side || failure.side === 'both')
        ? panel.foldable * wingFoldFraction(time, failure) : 0;
    }
    torsion?.applyIncidence(state);
    aero.solve(state.wake, wakeRate);
    if (leftAngle || rightAngle) for (const s of aero.stations) {
      if (!s.flapCoverage) continue;
      const qS = .5 * density * s.speed ** 2 * s.panel.area * s.flapCoverage;
      // Small-angle pressure drag of the deflected portion. The pitching
      // moment fades with separation just like the parent section moment.
      s.force.profileDrag += qS * flaps.chord * s.flapAngle ** 2;
      const moment = qS * s.panel.chord * flapMoment * s.flapAngle * (1 - s.force.detached);
      s.force.pitch += moment;
      s.force.acPitch += moment;
    }
    isolation.observeSections?.(aero.stations);
    const twistTorque = torsion?.sectionTorques();
    const left = emptyWing(recover), right = emptyWing(recover);
    for (const s of aero.stations) {
      const { panel, sign, speed, mount, axial, normal, cd, sd, fold, force: section, inducedDrag: induced } = s;
      const { arm, bend, flexArm, fraction } = panel;
      const wing = sign < 0 ? left : right;
      const lift = section.lift * (1 - fold);
      const drag = induced + (1 - fold) * section.profileDrag
        + fraction * .5 * density * axial ** 2 * plane.area * fold * foldedDragFactor;
      const cos = speed ? axial / speed : 1, sin = speed ? normal / speed : 0;
      const fn = -lift / cd * cos - drag * sin;
      const x = lift / cd * sin - drag * cos, y = fn * sign * sd, z = fn * cd;
      wing.lift += lift;
      wing.drag += drag;
      wing.inducedDrag += induced;
      wing.profileDrag += (1 - fold) * section.profileDrag;
      wing.x += x;
      wing.y += y;
      wing.z += z;
      wing.roll += sign * arm * z + mount * y;
      wing.pitch += section.pitch * (1 - fold);
      wing.yaw -= sign * arm * x;
      wing.mode -= bend * z;
      if (recover) wing.forces[panel.index] = -z;
      else if (isolation.ground) wing.bending -= flexArm * z;
      if (panel === aero.panels[0]) {
        wing.height = s.height;
        wing.axial = axial;
      }
    }
    // Retrieval cords stay on the test aircraft after starter release.
    // Resolve their forces at the actual spar, outside the shaft-line
    // drag approximation and separate from aerodynamic panel coefficients.
    if (launch.windSurface === 'runway' && !isolation.omitRecoveryLines) {
      addCord(left, -wingGripSpan, state.leftTip, state.leftTipRate, state.leftRunner);
      addCord(right, wingGripSpan, state.rightTip, state.rightTipRate, state.rightRunner);
    }
    function addCord(wing, arm, tip = 0, rate = 0, runner) {
      const z = CG_HEIGHT - sparAt(arm, tip);
      const height = centre.height - (arm * sb + z * cb) * cp;
      const air = sharedWind ?? stationWind(0, arm, z, lineWindHeight(height));
      const wind = attachmentWind(axes, air, arm, z, rate, state.u, state.v, state.w, state.p, state.q, state.r);
      const load = lineLoad(wind, density, height, runner);
      const x = load.forward * cp - load.down * sp;
      const down = load.forward * sp + load.down * cp;
      const y = load.right * cb + down * sb;
      const normal = down * cb - load.right * sb;
      wing.x += x;
      wing.y += y;
      wing.z += normal;
      wing.roll += arm * normal - z * y;
      wing.pitch += z * x;
      wing.yaw -= arm * x;
      wing.mode -= gripBend * normal;
      wing.cordZ = normal;
      if (isolation.ground) wing.bending -= (wingGripSpan - wingHinge(plane)) * normal;
    }
    // Two handlers pull down at the same spar station, in the CG plane.
    // Keep their point loads separate from aerodynamic lift and drag.
    const pull = isolation.departure?.lineForceAt(time) ?? 0;
    if (pull) {
      left.mode -= lineBend * pull;
      right.mode -= lineBend * pull;
    }
    if (recover) isolation.observeWingFlow?.(time, aero.stations, left.roll + right.roll);
    const { downwash, sidewash } = tailWake(aero.stations, axial, state.wake, wakeRate);
    const hub = stationFlow(plane.shaftForward, 0, hubZ), hubAxial = hub.axial;
    // At zero phase the lower blade moves right. The velocity at each
    // strip includes body rotation even in a spatially uniform wind.
    let disk;
    if (bladeWind) {
      const angle = state.propellerAngle ?? 0, sine = Math.sin(angle), cosine = Math.cos(angle);
      const axialRate = state.q * cosine - state.r * sine;
      const sweep = hub.side * cosine - hub.down * sine;
      const transverse = oblique ? Math.hypot(hub.side, hub.down) : 0;
      if (resolveSwirl || !uniform || axialRate || transverse || state.p) {
        disk = bladeWind(state.omega ?? 0, hubAxial, radius => {
          if (uniform) return { axial: hubAxial + radius * axialRate, sweep: sweep - radius * state.p };
          const flow = stationFlow(plane.shaftForward, radius * sine, hubZ + radius * cosine, !oblique);
          return oblique ? { axial: flow.axial, sweep: flow.side * cosine - flow.down * sine } : flow;
        }, undefined, transverse);
      }
      if (disk) {
        disk.side = oblique ? cosine * disk.tangent : 0;
        disk.down = oblique ? -sine * disk.tangent : 0;
        disk.pitch = cosine * disk.moment - plane.shaftForward * disk.down;
        disk.yaw = -sine * disk.moment + plane.shaftForward * disk.side;
      }
    }
    return { axes, wakeRate, twistTorque, downwash, sidewash, air: { speed, beta: beta / RADIANS_PER_DEGREE, pathAngle, headwind, updraft, axial },
      axial, left, right, structure: wingModel(left, right, state, !isolation.ground),
      lift: left.lift + right.lift, drag: bodyDrag + left.drag + right.drag,
      pitchMoment: left.pitch + right.pitch,
      rollMoment: left.roll + right.roll,
      yawMoment: left.yaw + right.yaw,
      x: left.x + right.x, y: left.y + right.y, z: left.z + right.z + 2 * pull, pull,
      dragScale: speed ? bodyDrag / speed : 0, along, across, up,
      hub, hubAxial, disk,
      tailFlow: stationFlow(-horizontal.arm, 0, tailZ, false, tailPatch), finFlow: stationFlow(-vertical.arm, 0, finZ) };
  }

  // A flight step ends where the next one begins. Reuse its derivative
  // unless the pilot changed a control. Midpoints need no stress recovery.
  function loadsAt(state, time, turnInput = 0, watts = plane.power, trace) {
    const loads = aeroLoads(state, time, !isolation.ground, state.rudderDeg ?? turnInput * profile.rudderLimitDeg);
    if (!isolation.ground) rates(state, time, 0, turnInput, loads, watts, trace);
    return loads;
  }

  function rates(state, time, pitchInput, turnInput, loads, watts = plane.power, trace) {
    // Bench tests can prescribe a surface directly without a pilot.
    const rudderDeg = state.rudderDeg ?? turnInput * profile.rudderLimitDeg;
    if (loads?.derivative && !trace && loads.rudderDeg === rudderDeg &&
        loads.elevatorDeg === state.elevatorDeg && loads.watts === watts) return loads.derivative;
    if (flaps && loads && loads.rudderDeg !== undefined && loads.rudderDeg !== rudderDeg)
      Object.assign(loads, aeroLoads(state, time, !isolation.ground, rudderDeg));
    const result = solve(state, rudderDeg, loads ?? aeroLoads(state, time, false, rudderDeg), watts, trace);
    if (loads && !isolation.ground) {
      loads.derivative = result;
      loads.rudderDeg = rudderDeg;
      loads.elevatorDeg = state.elevatorDeg;
      loads.watts = watts;
    }
    return result;
  }

  function solve(state, rudderDeg, loads, watts, trace) {
    const { q, p, r, omega = 0 } = state;
    const { tailFlow, finFlow, dragScale } = loads;
    const prop = loads.disk ?? rotor(omega, loads.hubAxial, watts, state.inputOmega, undefined, state);
    const { thrust, induced } = prop;
    // Game-only shaft stop during mandatory rest. Oppose the aerodynamic
    // torque, letting the one-way drive integrate the last partial turn.
    // Ordinary low-power pedalling and freewheel experiments are unchanged.
    const stopping = launch.trial && watts === 0;
    const shaftTorque = stopping ? Math.min(0,prop.shaftTorque) - 16 : prop.shaftTorque;
    const gyro = coupled && !isolation.omitGyro ? rotorGyro(state) : null;
    const approach = Math.max(0, loads.axial);
    const swirl = resolveSwirl && prop.ringTorque && diskSwirl(plane, density, loads.hubAxial, omega, prop);
    const wash = slipstream(loads.hubAxial, induced, isolation.instantSlipstream ? null : state.wake,
      loads.wakeRate, isolation.centeredSlipstream ? null : loads, p, swirl);
    const tail = elevator(tailFlow.axial, tailFlow.down - loads.downwash, -(state.elevatorDeg ?? 0) * RADIANS_PER_DEGREE,
      wash.horizontal, wash.horizontalFraction, wash.horizontalArm, wash.horizontalSwirl);
    const angle = rudderDeg * RADIANS_PER_DEGREE;
    const correction = rudderCorrection(state.wake, loads.wakeRate, angle,
      finFlow.axial + wash.verticalFraction * wash.vertical, finInduction);
    const fin = isolation.omitFin ? { axial: 0, normal: 0, normalMoment: 0, axialMoment: 0 } : rudder(finFlow.axial, finFlow.side - loads.sidewash, angle,
      wash.vertical, wash.verticalFraction, wash.verticalArm, wash.verticalSwirl, isolation.instantRudder ? 0 : correction);
    const side = loads.disk?.side ?? 0;
    const x = loads.x + tail.axial + fin.axial + thrust;
    const y = loads.y + fin.normal + side, z = loads.z + tail.normal + (loads.disk?.down ?? 0);
    // The horizontal span points right, the vertical span points down.
    const washRoll = tail.normalMoment - fin.normalMoment;
    if (trace) Object.assign(trace, wash, { induced, washRoll, tailSwirlW: tail.recovered, finSwirlW: fin.recovered, finSideN: fin.normal, tailNormalN: tail.normal });
    const torque = loads.rollMoment + washRoll - hubZ * side - finZ * fin.normal + (iy - iz) * q * r;
    // Approximate the resultant drag line by the shaft line at trim.
    const axialDrag = loads.air.speed ? loads.drag * loads.axial / loads.air.speed : 0;
    const driveMoment = isolation.omitDriveMoment ? 0 : hubZ * (thrust - axialDrag);
    // Transfer the resultant air and propeller loads to the shifted CG.
    // Keep the small changes in inertia and local station speeds out of
    // this quasi-static posture model, just as in the crank reaction.
    const { sp, cp, sb, cb } = loads.axes;
    const dragDown = dragScale * (loads.along * sp * cb - loads.across * sb - loads.up * cp * cb);
    const dragSide = dragScale * (loads.across * cb + (loads.along * sp - loads.up * cp) * sb);
    const shift = launch.trial ? trialCgShift(state.bodyShift, profile) : 0;
    const pitchMoment = loads.pitchMoment - shift * (z - dragDown) + driveMoment + (loads.disk?.pitch ?? 0)
      + horizontal.arm * tail.normal + tailZ * tail.axial + finZ * fin.axial + fin.axialMoment;
    const yawMoment = loads.yawMoment + shift * (y - dragSide) - tail.axialMoment - vertical.arm * fin.normal + (loads.disk?.yaw ?? 0);
    const motion = bodyMotion(state, loads.axes, plane.mass, {
      x, y, z, along: -dragScale * loads.along, across: -dragScale * loads.across, up: -dragScale * loads.up,
    });
    const pitchTorque = pitchMoment + (iz - ix) * r * p + (gyro?.pitch ?? 0);
    const normalGravity = GRAVITY * cp * cb;
    const normalForce = -z + dragDown - plane.mass * normalGravity;
    const angular = inertia.solve(loads.structure, torque, normalForce, pitchTorque, approach * q,
      normalGravity, isolation.ground);
    const drive = shaft && shaft.accelerate(state, angular, shaftTorque, watts);
    const acceleration = drive?.acceleration ?? (stopping ? undefined : prop.acceleration) ??
      rotorAcceleration(omega, state.inputOmega ?? omega, shaftTorque, watts, state);
    const twistRate = torsion?.couple(angular, state, loads.twistTorque);
    // Body-up acceleration projected back onto the heading and vertical axes.
    if (isolation.ground !== true) {
      if (loads.left.forces) recoverRenLoads(loads, angular, normalGravity, approach * q, apparentDensity, spanScale, plane.cantilever);
      const correction = angular.normal - normalForce / plane.mass;
      motion.u -= correction * sp * cb;
      motion.v += correction * sb;
      motion.w += correction * cp * cb;
    }
    return {
      ...motion, wake: loads.wakeRate, rollTorque: torque + (drive?.reaction ?? 0), twistRate,
      shaft, reaction: drive?.reaction,
      p: angular.p, q: angular.q, leftTipRate: angular.leftTipRate, rightTipRate: angular.rightTipRate,
      r: (yawMoment + (ix - iy) * p * q + (gyro?.yaw ?? 0)) / iz,
      leftTip: state.leftTipRate ?? 0, rightTip: state.rightTipRate ?? 0,
      bodyShift: launch.trial ? sprintPostureRate(state.bodyShift, pedalPower(watts, state.inputOmega, state.activation), plane.power) : 0,
      omega: acceleration, propellerAngle: omega, shaftTorque, watts,
    };
  }
  return { rates, loadsAt, location, inertia, prescribedCourse: false };
}
