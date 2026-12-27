import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Box3,Raycaster,Vector3} from 'three';
import {createRenAircraft} from '../src/rendering/aircraft/ren-model.js';
import {loadAircraftTemplate} from '../src/rendering/aircraft/model.js';
import {fitNagoya} from '../src/rendering/aircraft/nagoya.js';
import {parkedWing} from '../src/domain/powered-launch.js';
import {handlingStation,spanRatio} from '../src/domain/ren-wing.js';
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

for(const id of ['ren','nagoya'])test(id+'の前後の台は外装と回転面を避け、翼台は翼紐の外で桁を支える',async()=>{
  const bay=new Group(), stands=[new Group(),new Group(),new Group()];
  const model=createRenAircraft(await loadAircraftTemplate('ren'),id);
  if(id==='nagoya')fitNagoya(model);
  const profile=aircraftProfile(id);
  bay.add(model);
  model.position.y=model.userData.rollingClearance;
  model.userData.poseMechanisms({t:1,wing:parkedWing(profile)});
  fitStands(bay,stands)(model,0);
  assert.ok(!stands[2].visible);
  const trestles=bay.getObjectByName('ren-beam-stands');
  assert.ok(trestles.visible);
  bay.updateMatrixWorld(true);
  const bounds=new Box3().setFromObject(trestles);
  assert.ok(Math.abs(bounds.min.y)<.001);
  const shell=new Box3();
  model.traverse(o=>{if(o.name==='foam-fairing')shell.expandByObject(o);});
  assert.ok(bounds.min.z>new Box3().setFromObject(model.getObjectByName('propeller-swept-disk')).max.z);
  const v=new Vector3(), points=trestles.geometry.attributes.position;
  for(let i=0;i<points.count;i++) assert.ok(!shell.containsPoint(v.fromBufferAttribute(points,i)));
  const spar=model.getObjectByName('drive-shaft-carbon');
  for(const z of [-1.915,1.82]) for(const x of [-.039,.039]){
    const foot=new Raycaster(new Vector3(x,0,z),new Vector3(0,1,0)).intersectObject(spar)[0];
    const top=new Raycaster(new Vector3(x,2,z),new Vector3(0,-1,0)).intersectObject(trestles)[0];
    assert.ok(Math.abs(top.point.y-foot.point.y)<.005);
  }
  for (const stand of stands.slice(0,2)){
    assert.ok(stand.visible && Math.abs(stand.position.x)>handlingStation*spanRatio(profile));
    const [underside]=new Raycaster(stand.position,new Vector3(0,1,0))
      .intersectObject(model.getObjectByName('main-wing'),true);
    assert.ok(Math.abs(stand.position.z)<.01);
    assert.ok(Math.abs(stand.scale.y*1.015-underside.point.y)<.01);
  }
});
