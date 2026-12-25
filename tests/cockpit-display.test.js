import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { gpsRoute } from '../src/rendering/aircraft/ren-gps.js';
import { InstrumentDetail } from '../src/rendering/aircraft/instrument-detail.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createCockpitDisplay } from '../src/rendering/aircraft/display.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';

test('全機の計器でCanvasの左上をGLB表示面の左上に写す', t => {
  globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
  t.after(() => { delete globalThis.document; });
  for (const [aircraftId, create] of [
    ['ren', createRenAircraft], ['ryukai', createAircraft], ['qx25', createQx25Aircraft],
  ]) {
    const aircraft = create();
    createCockpitDisplay(aircraft, { aircraftId, describe() {} });
    const face = aircraft.getObjectByName('cockpit-screen');
    const { position, uv } = face.geometry.attributes;
    assert.equal(face.material.map.flipY, false);
    for (let i = 0; i < position.count; i++) {
      assert.equal(uv.getX(i), position.getX(i) < 0 ? 0 : 1);
      assert.equal(uv.getY(i), position.getY(i) > 0 ? 0 : 1);
    }
  }
});

test('聯のGPSはペダルが一周しても操縦者から四隅まで見える', async () => {
  const aircraft = createRenAircraft();
  const screen = aircraft.getObjectByName('cockpit-screen');
  const housing = aircraft.getObjectByName('cockpit-instrument-hardware');
  const detail = new InstrumentDetail(housing, screen);
  screen.parent.add(detail);
  await detail.load();
  assert.ok(detail.detail);
  detail.detail.visible = true;
  screen.geometry.computeBoundingBox();
  const { min, max } = screen.geometry.boundingBox;
  const objects = [];
  aircraft.traverseVisible(part => {
    if (part.isMesh && !part.material.transparent) objects.push(part);
  });
  for (let step = 0; step < 24; step++) {
    aircraft.userData.poseMechanisms({ crankAngle: step * Math.PI / 12 });
    aircraft.updateMatrixWorld(true);
    const eye = aircraft.getObjectByName('pilot-eye').getWorldPosition(new Vector3());
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        const corner = screen.localToWorld(new Vector3(.96 * x, .96 * y, max.z));
        const direction = corner.sub(eye);
        const ray = new Raycaster(eye, direction.clone().normalize(), .012, direction.length() + .0001);
        assert.equal(ray.intersectObjects(objects, false)[0]?.object.name, 'cockpit-screen');
      }
    }
  }
});

test('計器は近景でのみ外装を読み込み、往復や水面反射で表示面を取り替えない', async () => {
  const camera = new PerspectiveCamera(60, 2, .02, 1000);
  camera.userData.renderHeight = 600;
  const details = [];
  for (const create of [createAircraft, createQx25Aircraft, createRenAircraft]) {
    const plane = create();
    const screen = plane.getObjectByName('cockpit-screen');
    const housing = plane.getObjectByName('cockpit-instrument-hardware');
    const lod = new InstrumentDetail(housing, screen);
    screen.parent.add(lod);
    plane.updateMatrixWorld(true);
    const centre = lod.getWorldPosition(new Vector3());
    const view = (distance, side = 0) => {
      camera.position.copy(centre);
      camera.position.z += distance;
      camera.position.x += side;
      camera.updateMatrixWorld();
      lod.update(camera);
    };
    view(60);
    assert.ok(!lod.pending && !screen.visible && housing.visible);
    view(.5, 40);
    assert.ok(!lod.pending);
    view(.5);
    assert.ok(lod.pending && screen.visible && housing.visible);
    const request = lod.pending;
    view(.5);
    assert.equal(lod.pending, request);
    await request;
    view(.5);
    assert.ok(lod.detail.visible && !housing.visible && screen.visible);
    const front = lod.detail;
    assert.equal(front.getObjectByName('cockpit-screen'), undefined);
    const meshes = [];
    front.traverse(part => { if (part.isMesh) meshes.push(part); });
    details.push(meshes[0].geometry);
    const triangles = mesh => mesh.geometry.index.count / 3;
    assert.ok(triangles(housing) * 5 < meshes.reduce((n, m) => n + triangles(m), 0));
    view(60);
    assert.ok(!front.visible && housing.visible && !screen.visible);
    view(.5);
    assert.ok(front.visible && screen.visible && !housing.visible);
    assert.equal(lod.detail, front);
    assert.equal(screen, plane.getObjectByName('cockpit-screen'));
  }
  assert.equal(details[0], details[1]);
  assert.notEqual(details[1], details[2]);
});

test('精密計器を取得できない場合も表示面を残し、毎フレーム再試行しない', async () => {
  const plane = createRenAircraft();
  const screen = plane.getObjectByName('cockpit-screen');
  const housing = plane.getObjectByName('cockpit-instrument-hardware');
  let requests = 0;
  const lod = new InstrumentDetail(housing, screen, async () => { requests++; throw Error('offline'); });
  const camera = new PerspectiveCamera();
  camera.position.z = .5;
  camera.updateMatrixWorld();
  lod.update(camera);
  await lod.pending;
  lod.update(camera);
  assert.equal(requests, 1);
  assert.ok(screen.visible && housing.visible && !lod.pending);
});

test('機外から操縦席へ戻ると最新の計器値を一度だけ描き、読み上げは視点を問わず更新する', t => {
  const labels = [], descriptions = [];
  const ctx = new Proxy({ fillText: value => labels.push(value), createLinearGradient: () => ({addColorStop() {}}) },
    { get: (target, key) => target[key] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => { delete globalThis.document; });
  const aircraft = createRenAircraft();
  const display = createCockpitDisplay(aircraft, {
    aircraftId: 'ren', runway: { width: 30, length: 800 }, describe: value => descriptions.push(value),
  });
  const face = aircraft.getObjectByName('cockpit-screen');
  for (const speed of [6.2, 7.2])
    display.update({ speed, bottomHeight: 1.1, track: 0, forward: 80, right: 0, watts: 203 });
  assert.equal(labels.length, 0);
  assert.match(descriptions[0], /6\.2 m\/s/);
  assert.match(descriptions[1], /7\.2 m\/s/);
  face.onBeforeRender();
  face.onBeforeRender();
  assert.deepEqual(labels.slice(0,3), ['対気 m/s','高度 m','7.2']);
  assert.equal(labels.filter(value => value === '7.2').length,1);
});

test('聯の計器は次の輪への修正方向とペナルティ・中心通過を含む記録を表示する', () => {
  const flight = { courseId:1, courseLeg:2, forward:180, right:24, height:9 };
  assert.equal(gpsRoute(flight).time,'');
  const gps = gpsRoute({...flight, t:27.22, missed:1, centers:1});
  assert.equal(gps.time,'31.2');
  assert.equal(gps.cue,'←');
  assert.equal(gps.target.number,3);
  const finish = gpsRoute({...flight,courseLeg:5,courseTime:48.2});
  assert.equal(finish.time,'');
  assert.equal(finish.cue,'');
  assert.equal(finish.label,'完走 48.2 秒');
});
