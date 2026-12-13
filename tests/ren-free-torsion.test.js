import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { twistCoupling } from '../src/domain/ren-free-torsion.js';
import { freeGustTrial } from '../src/domain/ren-gust-trial.js';
import { renInertia } from '../src/domain/ren-inertia.js';
import { wingMatrices } from '../src/domain/ren-vibration.js';
import { halfSpan, renWingChord } from '../src/domain/ren-wing.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { bindModalWing } from '../src/rendering/aircraft/ren-modal-wing.js';

const parameters = { rigidity: 2000, offset: .1 };
const close = (a, b, tolerance = 1e-10) => assert.ok(Math.abs(a-b) < tolerance, a + ' vs ' + b);

test('Both wings satisfy the full mass and damping equations after block elimination', () => {
  const inertia = renInertia(aircraftProfile('ren'));
  const { mass, stiffness, resistance } = wingMatrices({ ...parameters, speed: 7.2 }, true);
  const state = { twist: [.002, -.001, .003, .001], twistRate: [.01, -.02, .03, .04], q: .1 };
  const torque = [1, -2, -1, 2], forces = [7, -4, 9, 10, -12];
  const input = inertia.impulseResponse(...forces);
  const a = { normal: input.normal, q: input.pitch, p: input.roll, leftTipRate: input.left, rightTipRate: input.right };
  const acc = twistCoupling(parameters, inertia)(a, state, torque);
  for (const j of [0, 2]) {
    const sign = j ? -1 : 1;
    const base = [j ? a.rightTipRate : a.leftTipRate, acc[j], acc[j+1], a.normal, a.q, sign*a.p];
    const rate = [0, state.twistRate[j], state.twistRate[j+1], 0, state.q, 0];
    for (let mode = 1; mode <= 2; mode++) {
      const i = j + mode - 1;
      const load = mass[mode].reduce((v, m, k) => v + m*base[k] + resistance[mode][k]*rate[k], 0);
      close(load + stiffness[mode]*state.twist[i], torque[i]);
      const reaction = row => mass[row][mode]*acc[i] + resistance[row][mode]*state.twistRate[i];
      forces[0] -= reaction(3);
      forces[1] -= reaction(4);
      forces[2] -= sign * reaction(5);
      forces[j ? 4 : 3] -= reaction(0);
    }
  }
  const expected = inertia.impulseResponse(...forces);
  close(a.normal, expected.normal);
  close(a.q, expected.pitch);
  close(a.p, expected.roll);
  close(a.leftTipRate, expected.left);
  close(a.rightTipRate, expected.right);
});

test('No gust leaves the loaded equilibrium unchanged, including with twist enabled', () => {
  for (const p of [null, parameters]) {
    const { samples, truncated } = freeGustTrial(p, { left: 0 });
    assert.equal(truncated, undefined);
    assert.equal(samples.at(-1).t, 5);
    for (const s of samples) {
      close(s.speed, 7.2);
      for (const k of ['height','pitch','bank','leftTwist','rightTwist','leftBend','rightBend']) close(s[k], 0);
    }
  }
});

test('Mirrored updraft reverses roll and drift, preserves pitch and converges under step halving', () => {
  const trial = (p, wind) => {
    const result = freeGustTrial(p, wind);
    assert.equal(result.truncated, undefined);
    return result.samples;
  };
  const left = trial(parameters, { left: .2 });
  const right = trial(parameters, { left: 0, right: .2 });
  const fine = trial(parameters, { left: .2, hz: 480 });
  const locked = trial(null, { left: .2 });
  const mirrored = { leftBend: 'rightBend', rightBend: 'leftBend', leftTwist: 'rightTwist', rightTwist: 'leftTwist' };
  for (const [i, s] of left.entries()) {
    for (const key of ['bank', 'pitch', 'right', 'speed', 'height', ...Object.keys(mirrored)]) {
      const mirror = mirrored[key] ?? key;
      close(s[key], (key === 'bank' || key === 'right' ? -1 : 1) * right[i][mirror]);
      close(s[key], fine[2*i][key], 1e-8);
    }
    close(locked[i].leftTwist, 0);
  }
  const peak = (samples, key) => Math.max(...samples.map(s => s[key]));
  assert.ok(peak(left, 'bank') > 0 && peak(left, 'bank') < peak(locked, 'bank'));
  assert.ok(peak(left, 'pitch') > peak(locked, 'pitch'));
  assert.ok(peak(locked, 'leftBend') > 0);
});

test('Do not present divergence or large disturbances as small-amplitude results', () => {
  assert.equal(freeGustTrial({ ...parameters, rigidity: 1000 }).truncated, 'divergence');
  assert.equal(freeGustTrial(parameters, { left: 2 }).truncated, 'range');
});

test('Blender ribs follow both twist modes about the selected axis, leaving the game rig intact', () => {
  const rig = createRenAircraft(), game = createRenAircraft();
  const pose = bindModalWing(rig);
  const s = freeGustTrial(parameters, { left: .2, duration: .7 }).samples.at(-1);
  for (const scale of [10, 1]) {
    pose(s, parameters.offset, scale);
    for (const sign of [-1, 1]) {
      const id = 'wing-frame-' + sign + '-rib';
      const mesh = rig.getObjectByName(id);
      const original = game.getObjectByName(id).geometry;
      assert.notEqual(mesh.geometry, original);
      assert.equal(original.morphAttributes.position.length, 4);
      const side = sign < 0 ? 'left' : 'right';
      const second = s[side+'Second'], first = s[side+'Twist'] + second;
      const xyz = original.attributes.position;
      const bend = original.morphAttributes.position[0];
      const point = new Vector3();
      let reach = 0;
      for (let i = 0; i < xyz.count; i += 13) {
        const y = Math.min(halfSpan, sign * xyz.getX(i));
        reach = Math.max(reach, y);
        const k = Math.PI * y / (2 * halfSpan);
        const angle = first * Math.sin(k) + second * Math.sin(3*k);
        const delta = s[side+'Bend'] * bend.getY(i) - (xyz.getZ(i) + .03*renWingChord(y))*angle;
        mesh.getVertexPosition(i, point);
        close(point.y, xyz.getY(i) + scale*delta, 1e-5);
      }
      assert.ok(reach > 15.9);
    }
  }
});
