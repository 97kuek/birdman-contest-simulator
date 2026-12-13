import test from 'node:test';
import assert from 'node:assert/strict';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { AIR_DENSITY } from '../src/domain/atmosphere.js';
import { renInertia } from '../src/domain/ren-inertia.js';
import { REN_STRUCTURE, renWingChord, renLiftArm, wingStations } from '../src/domain/ren-wing.js';

const plane = aircraftProfile('ren');
const near = (a, b, tolerance = 1e-5) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);

// Independent virtual-work check: integrate actual strip accelerations
// directly, with no symmetric/antisymmetric elimination or modal matrix.
function forces([up, q, p, left, right], density, speedTimesQ = 0) {
  const result = [plane.mass * up, plane.pitchInertia * q, plane.rollInertia * p, 0, 0];
  const n = 16384, width = plane.span / (2 * n);
  for (let i = 0; i < n; i++) {
    const fraction = (i + .5) / n, arm = fraction * plane.span / 2;
    const shape = fraction ** 2.5, c = renWingChord(arm), x = renLiftArm - c / 4;
    const dm = Math.PI * density * width * c ** 2 / 4;
    const dry = REN_STRUCTURE.halfMass * (1 - .8 * fraction) / (.6 * n);
    for (const sign of [-1, 1]) {
      const tip = sign < 0 ? left : right;
      const flex = shape * tip;
      const air = dm * (up - sign * arm * p + x * q + flex - speedTimesQ);
      result[0] += air + dry * flex;
      result[1] += air * x + dm * (q * c ** 2 / 32 + speedTimesQ * c / 4);
      result[2] -= sign * arm * (air + dry * flex);
      result[sign < 0 ? 3 : 4] += shape * (air + dry * (up - sign * arm * p + flex));
    }
  }
  return result;
}

test('Added mass equals the exact integral of the piecewise linear chord squared', () => {
  let volume = 0;
  for (let i = 1; i < wingStations.length; i++) {
    const [a, c] = wingStations[i - 1], [b, d] = wingStations[i];
    volume += Math.PI * (b - a) * (c*c + c*d + d*d) / 6;
  }
  for (const density of [0, 1, AIR_DENSITY]) near(renInertia(plane, density).added, volume * density);
});

test('Body and wing accelerations balance all five generalized forces at once', () => {
  for (const density of [0, AIR_DENSITY]) {
    const { solve } = renInertia(plane, density);
    const structure = { normal: 10, leftTipAcceleration: -1, rightTipAcceleration: 2 };
    const result = solve(structure, 42, -30, 5, .37, 10);
    const actual = forces([result.normal, result.q, result.p, result.leftTipRate, result.rightTipRate], density, .37);
    const modalMass = REN_STRUCTURE.halfMass * (1/6 - .8/7) / .6;
    const expected = [-30, 5, 42, -modalMass, 2 * modalMass];
    actual.forEach((v, i) => near(v, expected[i], .0003));
  }
});

test('Wheel impact conserves generalized momentum off the contact and dissipates kinetic energy', () => {
  const { wheelImpact } = renInertia(plane);
  for (const aft of plane.wheelStations) for (const side of [-.1, 0, .1]) {
    const before = [-.4, .03, -.1, 1, -2];
    const hit = wheelImpact(aft, side, ...before.slice(0, 3));
    const change = [hit.vertical, hit.pitch, hit.roll, hit.left, hit.right];
    const impulse = forces(change, AIR_DENSITY);
    const after = before.map((v, i) => v + change[i]);
    near(after[0] - aft * after[1] - side * after[2], 0, 1e-12);
    [1, -aft, -side, 0, 0].forEach((v, i) => near(impulse[i], v * impulse[0], .0003));
    const work = impulse.reduce((s, v, i) => s + v * (before[i] + after[i]) / 2, 0);
    assert.ok(work < 0);
  }
  const both = wheelImpact(0, 0, -.4, 0, 0, true);
  near(both.pitch, 0);
  near(both.left, both.right);
  assert.ok(both.left < 0);
});

test('Asymmetric contact impulse balances heave, pitch, roll and both wing modes', () => {
  for (const density of [0, AIR_DENSITY]) {
    const { impulseResponse } = renInertia(plane, density);
    const applied = [12, -3, 45, 4, 1];
    const hit = impulseResponse(...applied);
    const actual = forces([hit.normal, hit.pitch, hit.roll, hit.left, hit.right], density);
    actual.forEach((v, i) => near(v, applied[i], .0003));
  }
});
