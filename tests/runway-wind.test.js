import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Raycaster, Vector3, Group } from 'three';
import { windAt, windHeightFactor } from '../src/domain/weather.js';
import { SPINUP_SECONDS } from '../src/domain/powered-launch.js';
import { FlightSession } from '../src/application/flight-session.js';
import { createRunwayTrial } from '../src/application/runway-trial.js';
import { loadVenueModel } from '../src/rendering/authored-models.js';
import { createRunwayWind } from '../src/rendering/runway-wind.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' vs ' + b);
const weather = 'day-hard', offset = 7.25;

test('聯の予回転中、両会場の風と駆動は GO を同じ時刻ゼロとする', () => {
  const trial = createRunwayTrial([], weather, offset, { preSpin: true });
  const lake = new FlightSession([], weather, () => offset, undefined, 'ren');
  lake.prepareAttempt();
  for (const s of [lake.onDeck, trial.onGround]) near(s.windTime, -SPINUP_SECONDS);
  for (const seconds of [0, .73, 2, SPINUP_SECONDS, 9]) {
    for (const s of [trial.onGroundAt(seconds), lake.onDeckAt(seconds)]) {
      const t = Math.min(0, seconds - SPINUP_SECONDS);
      near(s.windTime, t);
      near(s.groundSpeed, 0);
      const wind = windAt(weather, s, t);
      near(s.headwind, wind.headwind * Math.cos(s.heading) + wind.crosswind * Math.sin(s.heading));
      near(s.updraft, wind.updraft);
    }
  }
  near(trial.advance(0).sample.headwind, trial.onGroundAt(SPINUP_SECONDS).headwind);
});

test('富士川の吹き流しは地面に接し、機体と異なる地点の風を向きと伸びに反映する', async () => {
  const landscape = await loadVenueModel('fujikawa-scenery');
  const pivot = landscape.getObjectByName('Windsock_pivot');
  const mast = pivot.parent.position;
  const ground = new Raycaster(new Vector3(mast.x, 10, mast.z), new Vector3(0, -1, 0))
    .intersectObject(landscape.getObjectByName('DEM_runway'))[0];
  near(mast.y, ground.point.y);
  const facility = new Group();
  facility.position.set(39, 0, 68);
  facility.rotation.y = .54;
  facility.add(landscape);
  const update = createRunwayWind(landscape);
  const cloth = pivot.getObjectByName('Windsock_cloth');
  const sample = { right: 0, forward: 38, t: 339, windTime: 12, gustOffset: offset };
  const base = mast.clone();
  function extension() {
    const speeds = cloth.userData.windSpeedsMps;
    for (const mesh of cloth.children) {
      assert.deepEqual(mesh.morphTargetInfluences, cloth.children[0].morphTargetInfluences);
    }
    return cloth.children[0].morphTargetInfluences.reduce((sum, w, i) => sum + w * speeds[i + 1], 0);
  }
  for (const mode of ['head', 'tail', 'cross', weather, 'night-hard', 'calm', weather]) {
    update(mode, sample);
    const { headwind, crosswind = 0 } = windAt(mode, { right: mast.x, forward: -mast.z, height: pivot.position.y,
      windSurface: 'runway', gustOffset: offset }, sample.windTime);
    const yaw = pivot.rotation.y;
    near(Math.sin(yaw) * extension(), crosswind);
    near(-Math.cos(yaw) * extension(), headwind);
    assert.deepEqual(mast, base);
  }
  assert.ok(Math.abs(windAt(weather, sample, sample.windTime).headwind + Math.cos(pivot.rotation.y) * extension()) > .01);
});

test('富士川では予回転・滑走・離陸後も走路からの高さで風速を求める', () => {
  const trial = createRunwayTrial([], weather, offset, { preSpin: true });
  const frames = [trial.onGroundAt(1), trial.advance(4).sample, trial.advance(10).sample];
  assert.ok(frames[2].liftOffAt > 0);
  for (const s of frames) {
    const atTen = windAt(weather, { ...s, height: 10 }, s.windTime);
    const ratio = Math.log1p(s.height / .03) / Math.log1p(10 / .03);
    near(s.headwind, ratio * (atTen.headwind * Math.cos(s.heading) + atTen.crosswind * Math.sin(s.heading)));
  }
});

test('聯の片翼が下がると高さによる向かい風の差がロールを増す。左右で対称になる', () => {
  const profile = aircraftProfile('ren');
  const level = { right: 0, forward: 0, height: 1, pathLength: 0, pitch: 0,
    u: 7.2, v: 0, w: 0, heading: 0, p: 0, q: 0, r: 0 };
  function isolated(surface, uniform = false) {
    // Same CG wind. Remove horizontal gradients, updrafts and crosswind.
    const field = (_, point) => ({
      headwind: 1.2 * windHeightFactor(uniform ? level.height : point.height, point.windSurface),
      updraft: 0,
    });
    const origin = { edgeRight: 0, edgeForward: 0, windSurface: surface };
    // Isolate wind shear from the suspended cords' roll moment.
    const model = poweredFlightDynamics(profile, origin, 'calm', 0, field, { omitRecoveryLines: true });
    return degrees => model.loadsAt({ ...level, bank: degrees * Math.PI / 180 }, 0);
  }
  const runway = isolated('runway'), lake = isolated('lake');
  near(runway(0).rollMoment, 0);
  near(isolated('runway', true)(5).rollMoment, 0);
  const right = runway(5), left = runway(-5);
  near(right.left.lift, left.right.lift);
  near(right.rollMoment, -left.rollMoment);
  assert.ok(right.left.lift > right.right.lift);
  assert.ok(right.rollMoment > lake(5).rollMoment && lake(5).rollMoment > 0);
});
