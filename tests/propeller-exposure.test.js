import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera } from 'three';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';

function fixture() {
  const plane = createRenAircraft(), camera = new PerspectiveCamera();
  const rotor = plane.getObjectByName('propeller');
  const sweep = plane.getObjectByName('propeller-exposure');
  camera.position.copy(rotor.position);
  camera.position.z += 4;
  return { plane, camera, rotor, sweep, expose: plane.userData.exposeRotor };
}

test('聯の回転描画は物理角と接水形状を変えず、停止・一時停止・真横では原形に戻る', () => {
  const { plane, camera, rotor, sweep, expose } = fixture();
  const hull = modelHull(plane).water.rotor;
  assert.equal(sweep.visible, false);
  for (const [rpm, seconds] of [[0, 1/60], [144, 0], [1, 1/60]]) {
    plane.userData.poseMechanisms({ propellerAngle: 1.13 });
    expose(camera, 144, 1/60);
    assert.ok(sweep.visible && !rotor.visible);
    assert.ok(sweep.quaternion.equals(rotor.quaternion));
    assert.equal(rotor.rotation.z, 1.13);
    expose(camera, rpm, seconds);
    assert.ok(rotor.visible && !sweep.visible);
  }
  expose(camera, 144, 1/60);
  assert.deepEqual(modelHull(plane).water.rotor, hull);
  camera.position.copy(rotor.position);
  camera.position.x += 4;
  expose(camera, 144, 1/60);
  assert.ok(rotor.visible && !sweep.visible);
});

test('正面から見た各断面の不透明度の積分は再生速度によらず元の羽根の角幅に一致する', () => {
  const { camera, rotor, sweep, expose } = fixture();
  const sections = [];
  for (const blade of rotor.children) {
    const p = blade.geometry.attributes.position, widths = new Map();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      widths.set(y, Math.max(widths.get(y) ?? 0, Math.abs(p.getX(i))));
    }
    sections.push(...[...widths].sort(([a], [b]) => Math.abs(a) - Math.abs(b)));
  }
  const { position, color } = sweep.geometry.attributes;
  const columns = position.count / sections.length;
  for (const rate of [.5, 1, 2]) {
    expose(camera, 144, rate / 60);
    assert.ok(sweep.visible);
    let i = 0;
    for (const [y, halfWidth] of sections) {
      let integral = 0, prev = 0;
      for (let j = 0; j < columns; j++, i++) {
        const angle = Math.atan2(-position.getX(i) / y, position.getY(i) / y);
        if (j) integral += (angle - prev) * (color.getW(i - 1) + color.getW(i)) / 2;
        prev = angle;
      }
      assert.ok(Math.abs(integral - 2 * Math.atan(halfWidth / Math.abs(y))) < 1e-6);
    }
  }
});
