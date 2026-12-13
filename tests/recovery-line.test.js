import assert from 'node:assert/strict';
import test from 'node:test';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { CG_HEIGHT } from '../src/domain/aircraft-dynamics.js';
import { AIR_DENSITY as rho } from '../src/domain/atmosphere.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { dragAreaPerMetre, freeLine, lineLength, lineLoad, weightPerMetre } from '../src/domain/recovery-line.js';
import { renSpar, recoverRenLoads } from '../src/domain/ren-spar.js';
import { REN_STRUCTURE, sparAt } from '../src/domain/ren-wing.js';
import { wingGripSpan } from '../src/domain/runway-support.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' vs ' + y);
const profile = aircraftProfile('ren');
const level = { forward: 0, right: 0, height: 6, pathLength: 0, u: 7.2, v: 0, w: 0, heading: 0,
  pitch: 0, bank: 0, p: 0, q: 0, r: 0, omega: profile.propulsion.rpm * RAD_PER_RPM };
function loads(state, omitRecoveryLines = false, windSurface = 'runway') {
  return poweredFlightDynamics(profile, { edgeRight: 0, edgeForward: 0, windSurface },
    'calm', 0, undefined, { omitRecoveryLines }).loadsAt(state, 0);
}

test('自由な回収索の張力は上昇中も降下中も自重と法線抗力の合力になる', () => {
  for (const down of [-3, -.5, 0, 1, 4]) for (const forward of [-12, -7.2, 0, 3]) {
    const wind = { forward, right: 1.5, down };
    const d = freeLine(wind, rho, 4);
    near(Math.hypot(d.forward, d.right, d.down), 1);
    const along = wind.forward * d.forward + wind.right * d.right + wind.down * d.down;
    const normal = Math.sqrt(forward ** 2 + wind.right ** 2 + down ** 2 - along ** 2);
    const force = lineLoad(wind, rho, 4);
    for (const axis of ['forward', 'right', 'down']) {
      const drag = rho * dragAreaPerMetre * normal * (wind[axis] - d[axis] * along);
      near(force[axis], lineLength * (drag + (axis === 'down' ? weightPerMetre : 0)));
    }
  }
});

test('地面に載った余長は翼に掛からず、翼を直接持つ場合は索が自由に垂れる', () => {
  const calm = { forward: 0, right: 0, down: 0 };
  near(lineLoad(calm, rho, 0).down, 0);
  near(lineLoad(calm, rho, 1).down, weightPerMetre);
  const hand = { holding: true, target: { direct: false, handY: 1.5 } };
  near(lineLoad(calm, rho, 2, hand).down, .5 * weightPerMetre);
  hand.target.direct = true;
  near(lineLoad(calm, rho, 2, hand).down, 2 * weightPerMetre);
});

test('富士川だけに装着した回収索の力と取付点モーメントを重複なく加える', () => {
  const a = loads(level), b = loads(level, true);
  const single = lineLoad({ forward: -level.u, right: 0, down: 0 }, rho, 6);
  near(a.x - b.x, 2 * single.forward);
  near(a.z - b.z, 2 * single.down);
  near(a.pitchMoment - b.pitchMoment, (CG_HEIGHT - sparAt(wingGripSpan, 0)) * 2 * single.forward);
  near(a.rollMoment, 0);
  near(a.yawMoment, 0);
  assert.ok(a.derivative.u < b.derivative.u && a.derivative.leftTipRate < b.derivative.leftTipRate);
  const lake = loads(level, false, 'lake');
  near(lake.x, b.x);
  near(lake.z, b.z);
  near(lake.structure.leftMoment, b.structure.leftMoment);
});

test('静止中の索の荷重は桁の取付点より内側のせん断力と曲げにだけ加わる', () => {
  const state = { ...level, u: 0, omega: 0 };
  const a = loads(state), b = loads(state, true);
  // Freeze rigid and modal accelerations to isolate the point force.
  const held = { normal: 0, p: 0, q: 0, leftTipRate: 0, rightTipRate: 0 };
  for (const load of [a, b]) recoverRenLoads(load, held, 0, 0, rho);
  const { sections } = renSpar.inspect(a.right.forces.map((x, i) => x - b.right.forces[i]));
  for (const cut of sections.filter(s => s.y >= REN_STRUCTURE.wireStation)) {
    near(cut.bending, -weightPerMetre * lineLength * Math.max(0, wingGripSpan - cut.y));
    near(cut.up, cut.y < wingGripSpan ? -weightPerMetre * lineLength : 0);
  }
});

test('低速での回頭は左右で逆向きの抗力を生み、反転すると索の制動モーメントも反転する', () => {
  function moment(r) {
    const state = { ...level, u: 0, r };
    return loads(state).yawMoment - loads(state, true).yawMoment;
  }
  assert.ok(moment(.15) < 0);
  near(moment(.15), -moment(-.15));
});

test('回収索の平衡は微風から強風、張力を失う直前まで元の法線方向の式を満たす', () => {
  for (const density of [1.05, rho, 1.35]) {
    const k = density * dragAreaPerMetre / weightPerMetre;
    const limit = 1 / Math.sqrt(k);
    for (const forward of [1e-6, .05, 2, 7.2, 25]) {
      for (const down of [-limit * (1 - 1e-6), -4, -.01, 0, 4, 8]) {
        const line = freeLine({ forward, right: 0, down }, density, .4);
        const normal = forward * line.down - down * line.forward;
        assert.ok(normal >= 0 && line.down > 0);
        assert.ok(Math.abs(k * normal ** 2 - line.forward) < 1e-10);
        near(line.tension, weightPerMetre * Math.min(.4, lineLength * line.down));
      }
      assert.equal(freeLine({ forward, right: 0, down: -1.001 * limit }, density, 3).tension, 0);
    }
  }
});
