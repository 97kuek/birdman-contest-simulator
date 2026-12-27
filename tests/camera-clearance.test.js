import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, Vector3 } from 'three';
import { clearAirframe, sceneryCeiling } from '../src/rendering/camera-clearance.js';

test('俯瞰カメラを翼と尾部の上に逃がし、翼端の外の視点は維持する', () => {
  assert.ok(clearAirframe(new Vector3(8, .6, 0), 24).y > 1.7);
  assert.ok(clearAirframe(new Vector3(0, .6, 5), 24).y > 1.6);
  assert.equal(clearAirframe(new Vector3(14, .6, 0), 24).y, .6);
});

test('岸の高さは後から届いた街区を含み、湖上の視点には影響しない', () => {
  const root = new Group();
  const map = sceneryCeiling(root);
  const house = new Mesh(new BoxGeometry(12, 16, 12));
  house.position.set(180, 8, 10);
  root.add(house);
  map.include(house);
  assert.ok(map.at(180, 10) > 16);
  assert.equal(map.at(0, 0), 0);
});

test('操縦席から着水時に機外に切り替え、機体が反転しても水平を保つ', async () => {
  const { createFlightCamera } = await import('../src/rendering/flight-camera.js');
  const facility = new Group(), modelBase = new Group(), pilot = new Group(), boat = { eye: new Group() };
  pilot.name = 'pilot-eye';
  pilot.position.y = 1;
  modelBase.add(pilot);
  facility.add(modelBase);
  boat.eye.position.set(45,2,-20);
  let atWater = false;
  const canvas = { clientWidth:1280,clientHeight:800,style:{},addEventListener(){},removeEventListener(){},getRootNode(){return this;} };
  const rig = createFlightCamera({ canvas,facility,modelBase,boat,aircraft:modelBase,
    preparing:()=>false,waterContact:()=>atWater,onViewChange(){},reduceMotion:{matches:false} });
  rig.setAspect(1.6);
  rig.setView('pilot');
  assert.equal(rig.view(),'pilot');
  atWater = true;
  rig.startLandingCamera();
  assert.equal(rig.view(),'aircraft');
  const eye = rig.camera.position.clone();
  assert.ok(eye.y>3 && eye.length()>12);
  modelBase.rotation.set(Math.PI,Math.PI,Math.PI/2);
  rig.moveCamera(new Vector3(0,-1.5,0));
  rig.update();
  assert.ok(eye.distanceTo(rig.camera.position)<.01);
  assert.ok(rig.camera.up.equals(new Vector3(0,1,0)));
  rig.setView('boat');
  rig.startLandingCamera();
  assert.equal(rig.view(),'boat');
});

async function replayCamera() {
  const { createFlightCamera } = await import('../src/rendering/flight-camera.js');
  const facility = new Group(), modelBase = new Group(), boat = { eye: new Group() };
  modelBase.userData.wingSpan = 32.2;
  modelBase.position.set(0,12,-300);
  facility.add(modelBase);
  boat.eye.position.set(25,2,-50);
  const canvas = { clientWidth:1280,clientHeight:800,style:{},addEventListener(){},removeEventListener(){},getRootNode(){return this;} };
  const rig = createFlightCamera({ canvas,facility,modelBase,boat,aircraft:modelBase,
    preparing:()=>false,replaying:()=>true,onViewChange(){},reduceMotion:{matches:false} });
  rig.setAspect(1.6);
  rig.setView('aircraft');
  return rig;
}

function frameRival(rig, right, forward) {
  rig.update({time:50},null,null,null,0,null,0,{right,forward,height:12});
  rig.camera.updateMatrixWorld();
  for (const point of [new Vector3(0,12,-300),new Vector3(right,12,-forward)]) {
    point.project(rig.camera);
    assert.ok(Math.abs(point.x)<1 && Math.abs(point.y)<1 && Math.abs(point.z)<1, point.toArray().join(', '));
  }
}

test('リプレイでボートマンから俯瞰に戻すと、再び2機を同じ構図で追う', async t => {
  let now = 0;
  t.mock.method(performance,'now',()=>now);
  const rig = await replayCamera();
  frameRival(rig,40,300);
  const eye = rig.camera.position.clone();
  rig.setView('boat');
  now += 2000;
  rig.update();
  rig.setView('aircraft');
  now += 2000;
  rig.update();
  frameRival(rig,40,300);
  assert.ok(eye.distanceTo(rig.camera.position)<.01);
});

test('リプレイを縦画面に切り替えてもゴーストを追い続ける', async () => {
  const rig = await replayCamera();
  rig.update({time:50});
  rig.setAspect(.5);
  frameRival(rig,0,340);
});
