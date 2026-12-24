import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { lensProfile } from '../src/rendering/flight-lens.js';
import { createDaylight } from '../src/rendering/daylight.js';
import { addLakeAndSky, sunDirection } from '../src/rendering/lake.js';
import { addSkyReflection } from '../src/rendering/sky.js';

test('スマホと非対応GPUは直接描画し、高解像度の中間画面は400万画素に収める', () => {
  assert.equal(lensProfile(820, 390, true, true, 4), null);
  assert.equal(lensProfile(1920, 1080, false, false, 4), null);
  assert.equal(lensProfile(0, 0, false, true, 4), null);
  assert.deepEqual(lensProfile(1920, 1080, false, true, 4), { x: 1920, y: 1080, samples: 4 });
  assert.equal(lensProfile(1600, 900, false, true, 0).samples, 0);
  for (const [width, height] of [[3840, 2160], [2880, 1800], [1800, 2880]]) {
    const { x, y, samples } = lensProfile(width, height, false, true, 4);
    assert.equal(samples, 0);
    assert.ok(x*y <= 4_000_000);
    assert.ok(Math.abs(x/y - width/height) < .002);
  }
});

test('湖面の影が機体に追従し、太陽・月と空・反射の向きが一致する', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2();
  scene.background = new THREE.Color();
  addSkyReflection(scene, 0x327696);
  const lake = addLakeAndSky(scene);
  const water = scene.children.find(o => o.isReflector);
  const sky = scene.children.find(o => o.geometry?.type === 'SphereGeometry');
  assert.ok(water.receiveShadow && water.material.lights);
  assert.equal(sky.material.uniforms.cloudLight, water.material.uniforms.cloudLight);
  const directLight = new THREE.DirectionalLight(), skyLight = new THREE.HemisphereLight();
  const platform = new THREE.Group(), lamp = new THREE.PointLight();
  platform.add(lamp);
  const setNight = createDaylight({ scene, directLight, skyLight, platform, lake });
  const focus = new THREE.Vector3(0, 10, 3);
  for (const night of [false, false, true, true, false]) {
    focus.add(new THREE.Vector3(-120, -1, 19));
    setNight(night, null, focus);
    assert.ok(directLight.target.position.equals(focus));
    const direction = directLight.position.clone().sub(focus).normalize();
    assert.ok(direction.distanceTo(water.material.uniforms.sunlight.value) < 1e-10);
    assert.equal(direction.distanceTo(sunDirection) > .01, night);
    assert.equal(lamp.visible, night);
    assert.equal(sky.material.uniforms.nightScene.value, +night);
  }
});
