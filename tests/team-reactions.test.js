import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { readModel } from '../analysis/model-fixture.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { createCrewMembers } from '../src/rendering/crew-model.js';
import { dressTeam } from '../src/rendering/crew-study/team.js';
import { workshopTeam } from '../src/rendering/workshop/inspection.js';
import { recoveryScene, pickupPoint } from '../src/rendering/recovery.js';

const members=createCrewMembers(await readModel('ground-crew.glb'));
dressTeam(members,'ryukai');
const current={crew:{members},model:new Group(),session:{aircraftId:'ryukai'}};
const pilot=new Group();
pilot.name='pilot';
current.model.add(pilot);

test('設計中は両翼に追従し、釣り合いの合図が済むと描画を止める',()=>{
  const bay=new Group(),show=workshopTeam(bay,false);
  const design={profile:aircraftProfile('custom',{span:22}),focus:'wing',tip:0,balanced:false};
  const draw=now=>show(current,true,false,now,design);
  draw(0);
  const left=bay.getObjectByName(members[0].root.name);
  const right=bay.getObjectByName(members[2].root.name);
  const x=right.position.x;
  assert.ok(x>9 && x<11);
  design.profile=aircraftProfile('custom',{span:28});
  draw(32);
  assert.equal(left.position.x,-right.position.x);
  assert.ok(right.position.x>x+2.5);
  draw(70);
  assert.equal(draw(120),false);
  design.focus='trim';
  draw(140);
  assert.equal(left.visible,false);
  const head=right.getObjectByName('Head');
  design.balanced=true;
  draw(180);
  draw(540);
  const raised=head.rotation.x;
  draw(820);
  assert.ok(head.rotation.x<raised-.3);
  draw(1800);
  assert.equal(draw(1900),false);
  show(current,false,false,2000);
  assert.equal(left.visible,true);
  assert.equal(left.position.x,-2.79);
});

test('着水後の惜しい記録、自己ベスト、大会記録で表情と両腕が変わり、リプレイで座席に戻る',()=>{
  const facility=new Group(),base=new Group(),camera=new PerspectiveCamera(38,.5,.05,200);
  const show=recoveryScene(facility);
  const point=pickupPoint(new Vector3(),base);
  const distance=5.9,bearing=Math.PI+.57;
  camera.position.set(distance*Math.sin(bearing),distance*.32,distance*Math.cos(bearing)+point.z);
  camera.lookAt(0,-.102*distance,point.z);
  camera.updateMatrixWorld();
  show(current,base,camera,0,null);
  show(current,base,camera,2.9,{close:true});
  const swimmer=facility.getObjectByName(members[1].root.name);
  const head=swimmer.getObjectByName('Head');
  const boat=facility.getObjectByName('救助艇');
  assert.equal(pilot.visible,false);
  assert.ok(head.morphTargetInfluences[2]<0);
  const hand=swimmer.getObjectByName('L_ArmEnd');
  const rest=hand.position.y;
  show(current,base,camera,3.6,{highlight:true,success:true});
  assert.ok(head.morphTargetInfluences[2]>.9);
  assert.ok(hand.position.y<rest+.08);
  assert.ok(swimmer.getObjectByName('R_ArmEnd').position.y>rest+.4);
  show(current,base,camera,3.6,{highlight:true,success:true,official:true});
  assert.ok(hand.position.y>rest+.4);
  for(const seconds of [3.6,3.9,4.3,4.7]){
    show(current,base,camera,seconds,{highlight:true,success:true,official:true});
    for(const name of ['Head','L_ArmEnd','R_ArmEnd']){
      const part=boat.getObjectByName(name).getWorldPosition(new Vector3()).project(camera);
      assert.ok(Math.abs(part.x)<.95 && part.y>0 && part.y<.95,name+' '+part.toArray().join(','));
    }
  }
  show(current,base,camera,0,null);
  assert.equal(boat.visible,false);
  assert.equal(pilot.visible,true);
});
