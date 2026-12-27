import test from 'node:test';
import assert from 'node:assert/strict';
import {Group} from 'three';
import {createAircraft} from '../src/rendering/aircraft.js';
import {createQx25Aircraft} from '../src/rendering/aircraft/qx25.js';
import {inspectionTools,workshopEquipment} from '../src/rendering/workshop/tools.js';
import {fitStands} from '../src/rendering/workshop/supports.js';
import {trainerModel} from '../src/rendering/trainer-model.js';
import {aircraftProfile} from '../src/domain/aircraft-profiles.js';

test('支持台は竜海とQX-25の外皮に接し、主翼を動かすと追従する',()=>{
  const bay=new Group();
  const stands=[new Group(),new Group(),new Group()];
  const fit=fitStands(bay,stands);
  for (const create of [createAircraft,createQx25Aircraft]) {
    const model=create();
    bay.add(model);
    model.position.y=.865;
    model.userData.poseMechanisms({t:1,wing:{leftTip:0,rightTip:0}});
    bay.updateMatrixWorld(true);
    fit(model,0);
    const [a,b,c]=stands.map(s=>s.scale.y*1.015);
    assert.ok(stands.every(s=>s.visible));
    assert.ok(Math.abs(a-b)<.01);
    assert.ok(create===createAircraft?a>1.36&&a<1.5:a>.92&&a<1.1,String(a));
    assert.ok(c>.85&&c<.91,String(c));
    const z=stands[0].position.z;
    model.getObjectByName('main-wing').position.z+=.13;
    bay.updateMatrixWorld(true);
    fit(model,1);
    assert.ok(Math.abs(stands[0].position.z-z-.13)<.0001);
    bay.remove(model);
  }
});

test('自作機の荷重表示と機体の移動に合わせて支持位置を更新する',()=>{
  const bay=new Group(), stands=[new Group(),new Group(),new Group()];
  const fit=fitStands(bay,stands);
  const model=trainerModel()(aircraftProfile('custom',{span:22}));
  bay.add(model);
  model.position.y=.865;
  const load=tip=>model.userData.poseMechanisms({t:1,wing:{leftTip:tip,rightTip:tip}});
  load(0); fit(model,1);
  const unloaded=stands[0].scale.y;
  assert.ok(stands.every(s=>s.visible));
  model.position.z=1.8;
  const prior=stands[2].position.z;
  fit(model,1);
  assert.ok(Math.abs(stands[2].position.z-1.8-prior)<.0001);
  load(.85); fit(model,2);
  assert.ok(stands[0].scale.y>unloaded+.04);
});

test('工具台は点検ごとに形状を共有し、作業中の機材は床の上で操縦席の通路を空ける',()=>{
  const cart=inspectionTools().chest;
  assert.equal(inspectionTools().chest.geometry,cart.geometry);
  const gear=workshopEquipment();
  for(const mesh of [cart,gear]){
    const geometry=mesh.geometry;
    assert.equal(geometry.attributes.position.count,geometry.attributes.color.count);
    geometry.computeBoundingBox();
    assert.ok(Math.abs(geometry.boundingBox.min.y)<.001);
    assert.ok(geometry.index.count<65536);
  }
  const {min,max}=gear.geometry.boundingBox;
  assert.ok(max.x<-3.5 && min.z<-1 && max.z>4.8);
});
