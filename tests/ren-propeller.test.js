import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { CG_HEIGHT } from '../src/domain/aircraft-dynamics.js';
import { AIR_DENSITY, propellerModel } from '../src/domain/powered-cruise.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { advanceDrive, propInertia } from '../src/domain/ren-drive.js';
import { bladeElements, chordMM } from '../src/domain/ren-propeller.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const profile = aircraftProfile('ren'), plane = profile.propulsion;
const trim = plane.rpm * RAD_PER_RPM;
const rotor = propellerModel(plane);
function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' vs ' + expected);
}

test('聯のプロペラの半径、軸位置、翼弦分布は表示する2枚のブレードと一致する', () => {
  const hub = createRenAircraft().getObjectByName('propeller');
  near(hub.position.y, plane.shaftHeight);
  near(-hub.position.z, plane.shaftForward);
  assert.equal(hub.children.length, 2);
  for (const blade of hub.children) {
    const p = blade.geometry.attributes.position;
    const sections = new Map();
    for (let i = 0; i < p.count; i++) {
      const r = Math.abs(p.getY(i));
      sections.set(r, Math.max(sections.get(r) ?? 0, 2 * Math.hypot(p.getX(i), p.getZ(i))));
    }
    const sorted = [...sections].sort(([a], [b]) => a - b);
    near(sorted.at(-1)[0], plane.radius, 1e-6);
    assert.deepEqual(sorted.map(([, chord]) => Math.round(chord * 1000)), chordMM);
  }
});

test('同じ144 rpmでも静止・巡航・風車でトルクと推力が変化し、無負荷回転にも抗力が残る', () => {
  const fixed = rotor(trim, 0, 0), level = rotor(trim, plane.speed, plane.power);
  const windmill = rotor(trim, 11, 0);
  assert.ok(fixed.thrust > level.thrust && fixed.shaftTorque < level.shaftTorque);
  near(level.thrust, plane.thrust);
  near(-level.shaftTorque * trim, plane.power);
  assert.ok(windmill.thrust < 0 && windmill.shaftTorque > 0 && windmill.induced < 0);
  const idle = rotor(109.58 * RAD_PER_RPM, plane.speed, 0);
  near(idle.shaftTorque, 0, .01);
  near(idle.thrust, -2.73, .02);
});

test('逆流から風車域まで翼素の直接積分と照合し、運動量と仕事の収支が閉じる', () => {
  const { solve } = bladeElements(plane);
  const budget = {};
  for (let i = -360; i <= 360; i++) {
    const angle = i * Math.PI / 720;
    const omega = 25 * Math.cos(angle) / plane.radius, axial = 25 * Math.sin(angle);
    const direct = solve(omega, axial);
    const fast = rotor(omega, axial, 0, 0, budget);
    near(fast.thrust, direct.thrust, .012);
    near(fast.shaftTorque, -direct.torque, .010);
    const flow = axial >= 0 ? axial + direct.induced : Math.abs(direct.induced);
    near(direct.thrust, 2 * AIR_DENSITY * Math.PI * plane.radius ** 2 * direct.induced * flow);
    near(-budget.shaft, budget.loss + budget.induced + budget.propulsion);
    assert.ok(budget.loss >= 0 && budget.induced >= 0);
  }
});

test('背風で回転が止まると残り時間に逆転も余分な仕事もしない', () => {
  const omega = .001;
  const { shaftTorque } = rotor(omega, -3, 0);
  assert.ok(shaftTorque < 0);
  const coast = advanceDrive({ omega, inputOmega: 0 }, shaftTorque, 0, 1 / 120);
  near(coast.omega, 0);
  near(coast.propellerAngle * shaftTorque, -.5 * propInertia * omega ** 2, 1e-14);
  const rest = advanceDrive(coast, shaftTorque, 0, 1 / 120);
  near(rest.propellerAngle, coast.propellerAngle);
});

test('機首のプロペラだけに届く向かい風とピッチ角速度で軸負荷とピッチ応答が変わる', () => {
  const s = { right: 0, forward: 0, height: 1e6, pathLength: 0, pitch: 0, bank: 0,
    heading: 0, u: plane.speed, v: 0, w: 0, p: 0, q: 0, r: 0, omega: trim };
  const hubGust = (_, pos) => ({ headwind: Math.abs(pos.forward - plane.shaftForward) < .01 ? 1 : 0, updraft: 0 });
  const model = poweredFlightDynamics(profile, { edgeRight: 0, edgeForward: 0 }, 'calm', 0, hubGust);
  const loads = model.loadsAt(s, 0);
  near(loads.axial, plane.speed);
  near(loads.hubAxial, plane.speed + 1);
  near(model.loadsAt({ ...s, q: .1 }, 0).hubAxial, plane.speed + 1 + .1 * (CG_HEIGHT - plane.shaftHeight));
  const rates = model.rates(s, 0, 0, 0, loads, plane.power);
  assert.ok(rates.u < 0 && rates.q > 0 && rates.omega > 0);
});
