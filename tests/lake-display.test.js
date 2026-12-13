import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three';
import { lakeWaves, PLATFORM_YAW, surfaceAt } from '../src/domain/lake-waves.js';
import { WEATHER } from '../src/domain/weather.js';
import { addLakeAndSky } from '../src/rendering/lake.js';
import { createChaseBoat } from '../src/rendering/chase-boat.js';
import { readModel } from '../analysis/model-fixture.js';

const up = new Vector3(0, 1, 0);
for (const compact of [false, true]) {
  test(`湖面の機首・翼端の解像度がカメラに依存しない（${compact ? '軽量' : '通常'}）`, () => {
    const scene = new Scene(), camera = new PerspectiveCamera();
    const lake = addLakeAndSky(scene, compact);
    const water = scene.children.find(o => o.isReflector);
    const { position, waveFootprint } = water.geometry.attributes;
    assert.ok(position.count <= (compact ? 9000 : 12500));
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    for (let i = 0; i < 12; i++) {
      const heading = .53*i, time = 17.3*i, offset = i+.4;
      const mode = i%2 ? 'day-hard' : 'night-hard';
      const weather = WEATHER[mode], { cross, head } = weather.field;
      const pose = { right: i*4, forward: 450-i, heading };
      const surface = surfaceAt(lakeWaves(mode, offset), pose, time);
      const focus = new Vector3(pose.right, 0, -pose.forward).applyAxisAngle(up, PLATFORM_YAW);
      const world = (x, z) => new Vector3(x, 1, z).applyAxisAngle(up, PLATFORM_YAW-heading).add(focus);
      const frame = { visualTime: 0, waveClock: time, weather, fluctuation: 0, angle: Math.atan2(cross, head),
        offset, age: -1, platformYaw: PLATFORM_YAW, heading };
      camera.position.copy(world(-25, 13));
      lake.update(camera, focus, frame);
      water.updateMatrixWorld();
      const transform = water.matrixWorld.clone();
      const uniforms = water.material.uniforms;
      assert.equal(uniforms.waveClock.value, time);
      assert.equal(uniforms.fieldTime.value, time);
      function level(index) {
        assert.ok(waveFootprint.getX(index) <= .301);
        return surface.at(-position.getY(index), position.getX(index));
      }
      for (const side of [-16.1, -12.55, 0, 12.55, 16.1]) {
        const aft = side ? .65*Math.sin(i) : -1.42;
        ray.ray.origin.copy(world(side, aft));
        const [{ face, barycoord: b }] = ray.intersectObject(water, false);
        const interpolated = b.x*level(face.a) + b.y*level(face.b) + b.z*level(face.c);
        assert.ok(Math.abs(interpolated - surface.at(aft, side)) < .006);
      }
      camera.position.copy(world(0, 0));
      lake.update(camera, focus, frame);
      water.updateMatrixWorld();
      assert.ok(transform.equals(water.matrixWorld));
    }
  });
}

test('追走艇は風と位相に応じて動き、シークで姿勢が再現され、カメラは揺れない', async () => {
  const boat = createChaseBoat(await readModel('chase-boat.glb.gz'));
  const hull = boat.group.getObjectByName('BoatHull');
  function pose(mode, t, offset) {
    boat.update(null, 0, t, null, undefined, mode, offset);
    boat.group.updateMatrixWorld();
    return hull.matrix.clone();
  }
  const calm = pose('calm', 0, 0);
  const eye = boat.eye.matrixWorld.clone();
  const first = pose('day-hard', 11, 2);
  assert.ok(!first.equals(calm));
  assert.ok(!first.equals(pose('day-hard', 12, 2)));
  assert.ok(!first.equals(pose('day-hard', 11, 3)));
  assert.ok(!first.equals(pose('night-hard', 11, 2)));
  assert.ok(first.equals(pose('day-hard', 11, 2)));
  assert.ok(eye.equals(boat.eye.matrixWorld));
  assert.ok(calm.equals(pose('calm', 11, 2)));
});
