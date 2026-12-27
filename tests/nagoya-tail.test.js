import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Box3, PerspectiveCamera } from 'three';
import { modelHull } from '../src/rendering/collision-hull.js';
import { loadAircraftTemplate } from '../src/rendering/aircraft/model.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren-model.js';
import { fitNagoya } from '../src/rendering/aircraft/nagoya.js';

const template=await loadAircraftTemplate('ren');
const model=createRenAircraft(template,'nagoya');
fitNagoya(model);

test('名大TTの水平尾翼は尾筒の軸に揃い、操舵しても垂直尾翼と重ならない',()=>{
  const tail=model.getObjectByName('elevator-hinge');
  const fin=model.getObjectByName('rudder-hinge');
  assert.equal(tail.position.y,model.getObjectByName('propeller').position.y);
  const vertical=new Box3().setFromObject(fin);
  assert.ok(vertical.max.y-tail.position.y>3*(tail.position.y-vertical.min.y));
  for(const elevatorDeg of [-10,0,10])for(const rudderDeg of [-12.5,0,12.5]){
    model.userData.poseMechanisms({elevatorDeg,rudderDeg});
    assert.ok(!new Box3().setFromObject(tail).intersectsBox(new Box3().setFromObject(fin)));
  }
  model.userData.poseMechanisms({});
});

test('名大TTは回転中も青地と淡い翼端を描き、聯の羽根や接水判定には影響しない',()=>{
  const ren=createRenAircraft(template);
  const original=modelHull(ren), hull=modelHull(model);
  assert.deepEqual(hull.water.rotor,original.water.rotor);
  assert.equal(hull.elevatorHingeZ,original.elevatorHingeZ);
  assert.equal(hull.hingeZ,original.hingeZ);
  assert.ok(!ren.getObjectByName('propeller-blade').geometry.attributes.color);
  const sweep=model.getObjectByName('propeller-exposure');
  const camera=new PerspectiveCamera();
  camera.position.copy(sweep.position);
  camera.position.z+=4;
  model.userData.exposeRotor(camera,144,1/60);
  assert.ok(sweep.visible);
  for (const part of [sweep,...model.getObjectByName('propeller').children]) {
    const {color,position}=part.geometry.attributes;
    const blue=i=>color.getZ(i)>color.getX(i);
    for(let i=0;i<position.count;i++) {
      const r=Math.abs(position.getY(i));
      if(r<1.20)assert.ok(blue(i));
      if(r>1.45)assert.ok(!blue(i));
    }
  }
});

test('名大TTは片持ち翼と専用の扉を持ち、聯の張線とカバーは元のまま残る',()=>{
  const ren=createRenAircraft(template);
  assert.equal(ren.getObjectsByProperty('name','-wire').length,2);
  assert.equal(model.getObjectsByProperty('name','-wire').length,0);
  assert.ok(ren.getObjectByName('ren-cockpit-frame-foam'));
  assert.equal(model.getObjectByName('ren-cockpit-frame-foam'),undefined);
  const glass=model.getObjectByName('windshield');
  const rim=model.getObjectByName('名大・透明扉の骨組み');
  model.userData.showCanopyFrame(false);
  assert.ok(glass.visible && !rim.visible && model.getObjectByName('ren-cockpit-frame-carbon').visible);
  model.userData.showCanopyFrame(true);
  assert.ok(rim.visible);
  const frames=modelHull(model).water.fairing;
  assert.ok(frames.length>15 && frames.length<30);
  for (const [i,f] of frames.entries()) {
    assert.ok([f.width,f.up,f.radius,f.aft].every(Number.isFinite));
    if(i>0)assert.ok(f.aft>frames[i-1].aft);
    if(i>0 && i<frames.length-1)assert.ok(f.radius>0 && f.width>0);
  }
});
