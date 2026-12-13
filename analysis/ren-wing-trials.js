// node analysis/ren-wing-trials.js [steps|swirl|skew|slipstream|oblique|coupled|gyro|shaft|propeller|trim|gust|decay|steering|ablation|recovery|wake|spar] [Hz]
import { createRenSpar, renSpar } from '../src/domain/ren-spar.js';
import { createContactQuery } from '../src/domain/contact-query.js';
import { advanceWake, createWake } from '../src/domain/ren-aerodynamics.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { releaseState } from '../src/domain/aircraft-dynamics.js';
import { advanceState, launchProfile, STEPS_PER_SECOND } from '../src/domain/flight.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { diskSwirl } from '../src/domain/ren-swirl.js';
import { AIR_DENSITY, propellerModel } from '../src/domain/powered-cruise.js';
import { RADIANS_PER_DEGREE, RAD_PER_RPM } from '../src/domain/units.js';
import { advanceControls } from '../src/domain/control-travel.js';

const hz = Number(process.argv[3] ?? STEPS_PER_SECOND);
if (!Number.isSafeInteger(hz) || hz < 1) throw new RangeError('Invalid integration rate');
const profile = aircraftProfile('ren');
const plane = profile.propulsion;
const trial = process.argv[2] ?? 'steps';
const launch = launchProfile();
if (trial === 'oblique' || trial === 'coupled' || trial === 'swirl') launch.rotorMode = trial;
if (trial === 'slipstream' || trial === 'skew') launch.rotorMode = 'oblique';
if (trial === 'shaft' || trial === 'gyro') launch.rotorMode = 'coupled';
const dynamics = poweredFlightDynamics(profile, launch, 'calm', 0, undefined, {
  omitGyro: trial === 'shaft', omitShaftReaction: trial === 'gyro',
});
// CG altitude at 90 s in release 40d8410's zero-wind trial. Start both models
// here to exclude the difference accumulated during launch and the first 90 s.
const comparisonHeight = 11.386902371717468;
const trimInduction = propellerModel(plane)(plane.rpm * RAD_PER_RPM, plane.speed, plane.power).induced;
const designState = { ...releaseState(launch, true, true, profile), height: comparisonHeight,
  u: plane.speed, w: 0, omega: plane.rpm * RAD_PER_RPM, propellerAngle: 0 };
const trimSwirl = trial === 'swirl' && diskSwirl(plane, AIR_DENSITY, plane.speed, designState.omega,
  dynamics.loadsAt(designState, 0).disk);
const steady = {};
if (trimSwirl) dynamics.rates(designState, 0, 0, 0, undefined, plane.power, steady);
const cruiseState = height => ({ ...designState, height,
  wake: createWake(trimInduction, trimSwirl, steady.verticalSwirl?.spin) });
const wingAboveCG = dynamics.loadsAt(cruiseState(0), 0).left.height;

function levelTrim(cgHeight) {
  const state = cruiseState(cgHeight);
  const drag = dynamics.loadsAt(state, 0).drag;
  const rotor = propellerModel(plane);
  let low = 0, high = state.omega * 1.2;
  for (let i = 0; i < 52; i++) {
    const mid = (low + high) / 2;
    if (rotor(mid, plane.speed, 0).thrust < drag) low = mid;
    else high = mid;
  }
  const omega = (low + high) / 2;
  // Resting feet disengage the freewheel. Balance torque directly,
  // without mixing the free and the coupled rotational inertias.
  const watts = -omega * rotor(omega, plane.speed, 0).shaftTorque;
  return { omega, watts, drag };
}

function* trajectory(model, initial, watts, rudder, seconds, elevator = 0, releaseAt = Infinity, startTime = 0) {
  let s = { rudderDeg: 0, ...initial };
  const dt = 1 / hz, endControls = {};
  for (let k = 0; k <= seconds * hz; k++) {
    const t = startTime + k / hz;
    yield { t, s };
    if (k === seconds * hz) break;
    const pitch = t < releaseAt ? elevator : 0, turn = t < releaseAt ? rudder : 0;
    const mid = advanceState(s, model.rates(s, t, pitch, turn, undefined, watts), dt / 2);
    advanceControls(s, endControls, pitch, turn, dt, profile, undefined, t, mid);
    const next = advanceState(s, model.rates(mid, t + dt / 2, pitch, turn, undefined, watts), dt);
    s = Object.assign(next, endControls);
  }
}

function wingGust(side, peak = .5) {
  return (_mode, pos, time) => {
    const exposed = side === 0 || side * (pos.right - launch.edgeRight) > 3;
    const updraft = exposed && time <= 1 ? peak * Math.sin(Math.PI * time) ** 2 : 0;
    return { headwind: 0, crosswind: 0, updraft };
  };
}

if (trial === 'spar') {
  if (hz % 20) throw new RangeError('Use a multiple of 20 Hz for the structural comparison');
  const cases = [
    ['nominal', renSpar], ['soft-wire', createRenSpar({ wireE: 50e9 })],
    ['stiff-wire', createRenSpar({ wireE: 200e9 })], ['slack-10mm', createRenSpar({ slack: .01 })],
    ['thin', createRenSpar({ thickness: .0006 })], ['thick', createRenSpar({ thickness: .0014 })],
  ];
  const { omega, watts } = levelTrim(comparisonHeight);
  console.log('input,seconds,side,case,support_N,tension_N,wire_MPa,y_m,OD_mm,vertical_N,bending_Nm,axial_N,upper_MPa,lower_MPa');
  for (const [input, gust, pitch] of [['trim', 0, 0], ['pull', 0, 1], ['left', -1, 0], ['right', 1, 0]]) {
    const model = gust ? poweredFlightDynamics(profile, launch, 'calm', 0, wingGust(gust)) : dynamics;
    const initial = { ...cruiseState(comparisonHeight), omega };
    for (const { t, s } of trajectory(model, initial, watts, 0, input === 'trim' ? 0 : 2, pitch, .5)) {
      if (!Number.isInteger(t * 20) || (t === 0 && input !== 'trim')) continue;
      const loads = model.loadsAt(s, t);
      for (const side of ['left', 'right']) for (const [label, spar] of cases) {
        const result = spar.inspect(loads[side].forces);
        for (const cut of result.sections) {
          const values = [loads.structure[side + 'Support'], result.tension, result.wireStress / 1e6,
            cut.y, cut.diameter * 1000, cut.up, cut.bending, cut.axial, cut.upperPa / 1e6, cut.lowerPa / 1e6];
          console.log([input, t, side, label, ...values.map(v => v.toFixed(4))].join(','));
        }
      }
    }
  }
} else if (trial === 'propeller') {
  console.log('drive_moment,watts,seconds,airspeed_mps,height_change_m,pitch_deg,rpm');
  for (const active of [0, 1]) {
    const model = poweredFlightDynamics(profile, launch, 'calm', 0, undefined, { omitDriveMoment: !active });
    for (const power of [0, 203, 300]) {
      for (const { t, s } of trajectory(model, cruiseState(comparisonHeight), power, 0, 10)) {
        if (!Number.isInteger(t)) continue;
        const values = [Math.hypot(s.u, s.w), s.height - comparisonHeight, s.pitch / RADIANS_PER_DEGREE, s.omega / RAD_PER_RPM];
        console.log([active, power, t, ...values.map(x => x.toFixed(6))].join(','));
      }
    }
  }
} else if (trial === 'skew') {
  // Fix forward speed, heading, attitude, position and shaft speed. Allow
  // the blade angle and all wake variables to evolve for 12 measured turns.
  // Compare with a free flight from the same state, including its drift.
  console.log('wash,cross_from_right_mps,h_right_m,v_right_m,h_fraction,v_fraction,fin_N_per_deg,roll_Nm,free_right_m,free_heading_deg,free_bank_deg');
  for (const crosswind of [-1.5, -1, -.5, 0, .5, 1, 1.5]) {
    const wind = { headwind: 0, crosswind, updraft: 0 };
    for (const centeredSlipstream of [true, false]) {
      const model = poweredFlightDynamics(profile, launch, 'calm', 0, () => wind, { centeredSlipstream });
      const state = cruiseState(comparisonHeight), dt = 1 / hz;
      const keys = ['hRight', 'vRight', 'horizontalFraction', 'verticalFraction', 'finSlope', 'washRoll'];
      const sums = keys.map(() => 0);
      for (let i = 0; i < 8 * hz; i++) {
        const t = i / hz, a = {}, b = {};
        state.propellerAngle = t * state.omega;
        const rate = model.rates(state, t, 0, 0);
        const mid = { ...state, wake: advanceWake(state.wake, rate.wake, dt / 2), propellerAngle: (t + dt / 2) * state.omega };
        const next = model.rates(mid, t + dt / 2, 0, 0);
        if (i >= 3 * hz) {
          const loads = model.loadsAt(mid, t + dt / 2);
          model.rates({ ...mid, rudderDeg: -1 }, t + dt / 2, 0, 0, loads, plane.power, a);
          model.rates({ ...mid, rudderDeg: 1 }, t + dt / 2, 0, 0, loads, plane.power, b);
          a.finSlope = (b.finSideN - a.finSideN) / 2;
          a.washRoll = (a.washRoll + b.washRoll) / 2;
          keys.forEach((key, j) => { sums[j] += a[key]; });
        }
        state.wake = advanceWake(state.wake, next.wake, dt);
      }
      let last;
      for (const { s } of trajectory(model, cruiseState(comparisonHeight), plane.power, 0, 10)) last = s;
      const values = [...sums.map(sum => sum / (5 * hz)), last.right, last.heading / RADIANS_PER_DEGREE, last.bank / RADIANS_PER_DEGREE];
      console.log([centeredSlipstream ? 'centered' : 'skew', crosswind, ...values.map(x => x.toFixed(6))].join(','));
    }
  }
} else if (trial === 'slipstream') {
  // Same initial steady design point. Compare only wake geometry and transport.
  console.log('wash,watts,seconds,disk_mps,horizontal_mps,vertical_mps,horizontal_fraction,vertical_fraction,tail_normal_N,pitch_deg,height_change_m');
  const height = 1e6; // suppress ground effect
  for (const [wash, isolation] of [['legacy', { legacySlipstream: true }], ['instant', { instantSlipstream: true }], ['convected', { centeredSlipstream: true }], ['skew', {}]]) {
    const model = poweredFlightDynamics(profile, launch, 'calm', 0, undefined, isolation);
    for (const watts of [0, 203, 300]) {
      for (const { t, s } of trajectory(model, cruiseState(height), watts, 0, 10)) {
        if (!Number.isInteger(t * 4)) continue;
        const trace = {};
        model.rates(s, t, 0, 0, undefined, watts, trace);
        const values = [trace.induced, trace.horizontal, trace.vertical, trace.horizontalFraction, trace.verticalFraction,
          trace.tailNormalN, s.pitch / RADIANS_PER_DEGREE, s.height - height];
        console.log([wash, watts, t, ...values.map(x => x.toFixed(7))].join(','));
      }
    }
  }
} else if (trial === 'steps' || launch.rotorMode) {
  console.log('rudder,watts,seconds,airspeed_mps,height_change_m,vertical_speed_mps,rpm,bank_deg,track_change_deg');
  for (const rudder of [0, 1]) for (const watts of [0, 203, 300]) {
    for (const { t, s } of trajectory(dynamics, cruiseState(comparisonHeight), watts, rudder, 10)) {
      if (!Number.isInteger(t)) continue;
      const track = s.heading + Math.atan2(s.v, s.u);
      const values = [Math.hypot(s.u, s.v, s.w), s.height - comparisonHeight, s.w, s.omega / RAD_PER_RPM,
        s.bank / RADIANS_PER_DEGREE, track / RADIANS_PER_DEGREE];
      console.log([rudder, watts, t, ...values.map(x => x.toFixed(6))].join(','));
    }
  }
} else if (trial === 'trim') {
  console.log('wing_height_m,drag_N,watts,rpm,10s_height_change_m');
  for (const h of [3, 5, 10, comparisonHeight + wingAboveCG, 20, 32.2]) {
    const state = cruiseState(h - wingAboveCG);
    const { omega, watts, drag } = levelTrim(state.height);
    const last = [...trajectory(dynamics, { ...state, omega }, watts, 0, 10)].at(-1).s;
    console.log([h, drag, watts, omega / RAD_PER_RPM, last.height - state.height].join(','));
  }
} else if (trial === 'gust') {
  console.log('wing,seconds,bank_deg,roll_rate_deg_s');
  for (const side of [-1, 1, 0]) {
    const model = poweredFlightDynamics(profile, launch, 'calm', 0, wingGust(side));
    const { omega, watts } = levelTrim(comparisonHeight);
    const initial = { ...cruiseState(comparisonHeight), omega };
    for (const { t, s } of trajectory(model, initial, watts, 0, 10)) {
      console.log([side, t, s.bank / RADIANS_PER_DEGREE, s.p / RADIANS_PER_DEGREE].join(','));
    }
  }
} else if (trial === 'decay') {
  // A numerical free-air reference removes the height derivative of
  // induced drag. The second test includes ground effect over the lake.
  const { createRenAircraft } = await import('../src/rendering/aircraft/ren.js');
  const { modelHull } = await import('../src/rendering/collision-hull.js');
  const project = createContactQuery(modelHull(createRenAircraft()));
  console.log('case,seconds,bank_deg,heading_deg,height_change_m,airspeed_mps,event');
  for (const [label, height, peak] of [['linear', 1e6, .005], ['free', 1e6, .5], ['lake', comparisonHeight, .5]]) {
    const model = poweredFlightDynamics(profile, launch, 'calm', 0, wingGust(-1, peak));
    const { omega, watts } = levelTrim(height);
    for (const { t, s } of trajectory(model, { ...cruiseState(height), omega }, watts, 0, 600)) {
      const { structure } = model.loadsAt(s, t);
      const contact = label === 'lake' && s.height + project(s.pitch, s.bank, 0, s.elevatorDeg,
        { leftTip: s.leftTip, rightTip: s.rightTip, leftTwist: structure.leftTwist, rightTwist: structure.rightTwist }).bottom <= 0;
      const event = structure.failedSide ? 'failure' : contact ? 'contact' : '';
      if (event || t === 1 || t === 10 || t % 60 === 0) console.log([label, t, s.bank / RADIANS_PER_DEGREE,
        s.heading / RADIANS_PER_DEGREE, s.height - height, Math.hypot(s.u, s.v, s.w), event].join(','));
      if (event) break;
    }
  }
} else if (trial === 'wake') {
  // Separate the steady influence of the wing from wake convection.
  const { omega, watts } = levelTrim(comparisonHeight);
  const initial = { ...cruiseState(comparisonHeight), omega };
  console.log('input,model,seconds,downwash_delta_mps,sidewash_mps,pitch_deg,bank_deg,heading_deg,height_delta_m');
  for (const [input, elevator, rudder, field] of [
    ['pitch', .25, 0], ['turn', 0, .25], ['gust', 0, 0, wingGust(-1)],
  ]) {
    for (const [label, options] of [
      ['uncoupled', { omitWash: true }], ['instant', { instantWash: true }],
      ['dry', { omitApparentMass: true }], ['convected', {}],
    ]) {
      const model = poweredFlightDynamics(profile, launch, 'calm', 0, field, options);
      for (const { t, s } of trajectory(model, initial, watts, rudder, 10, elevator, 1)) {
        if (!Number.isInteger(t * 4)) continue;
        const { downwash, sidewash } = model.loadsAt(s, t);
        const angles = [s.pitch, s.bank, s.heading].map(x => x / RADIANS_PER_DEGREE);
        console.log([input, label, t, downwash, sidewash, ...angles, s.height - comparisonHeight].join(','));
      }
    }
  }
} else if (trial === 'steering') {
  console.log('control,seconds,pitch_deg,heading_deg,bank_deg,track_deg,height_change_m');
  const { omega, watts } = levelTrim(comparisonHeight);
  const initial = { ...cruiseState(comparisonHeight), omega };
  for (const control of ['elevator', 'rudder']) {
    const elevator = control === 'elevator' ? .25 : 0;
    const rudder = control === 'rudder' ? .25 : 0;
    for (const { t, s } of trajectory(dynamics, initial, watts, rudder, 10, elevator, 1)) {
      const track = s.heading + Math.atan2(s.v, s.u);
      const angles = [s.pitch, s.heading, s.bank, track].map(x => x / RADIANS_PER_DEGREE);
      console.log([control, t, ...angles, s.height - initial.height].join(','));
    }
  }
} else if (trial === 'ablation' || trial === 'recovery') {
  const field = wingGust(-1);
  const model = isolation => poweredFlightDynamics(profile, launch, 'calm', 0, field, isolation);
  const complete = model({});
  const { omega, watts } = levelTrim(comparisonHeight);
  const initial = { ...cruiseState(comparisonHeight), omega };
  // Branch from the same state just as the left-wing gust finishes.
  const atRelease = [...trajectory(complete, initial, watts, 0, 1)].at(-1).s;
  const cases = trial === 'ablation' ? [
    ['neutral', complete], ['no-fin', model({ omitFin: true })],
    ['no-wing-sideflow', model({ omitWingSideflow: true })],
    ['no-wing-yaw-speed', model({ omitWingYawSpeed: true })],
  ] : [['neutral', complete], ['quarter', complete, -.25], ['half', complete, -.5],
    ['full-short', complete, -1, 1.5], ['full', complete, -1]];
  console.log('case,seconds,bank_deg,roll_rate_deg_s,yaw_rate_deg_s,beta_deg,fin_side_N,left_minus_right_axial_mps,left_minus_right_lift_N,wing_roll_Nm,height_change_m');
  for (const [label, dynamics, rudder = 0, releaseAt = 2] of cases) {
    for (const { t, s } of trajectory(dynamics, atRelease, watts, rudder, 9, 0, releaseAt, 1)) {
      const loads = dynamics.loadsAt(s, t), trace = {};
      dynamics.rates(s, t, 0, t < releaseAt ? rudder : 0, loads, watts, trace);
      const angles = [s.bank, s.p, s.r].map(x => x / RADIANS_PER_DEGREE);
      console.log([label, t, ...angles, loads.air.beta, trace.finSideN,
        loads.left.axial - loads.right.axial, loads.left.lift - loads.right.lift,
        loads.rollMoment, s.height - initial.height].join(','));
    }
  }
} else throw new RangeError('Unknown trial: ' + trial);
