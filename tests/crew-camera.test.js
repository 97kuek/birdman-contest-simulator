import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3, PerspectiveCamera, EventDispatcher, Raycaster } from 'three';
import { readModel } from '../analysis/model-fixture.js';
import { launchProfile } from '../src/domain/launch.js';
import { createLaunchCrew } from '../src/rendering/crew.js';
import { dressTeam } from '../src/rendering/crew-study/team.js';
import { workshopTeam } from '../src/rendering/workshop/inspection.js';
import { crewCamera } from '../src/rendering/crew-camera.js';
import { wingOverview } from '../src/rendering/wing-overview.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { createFlightCamera } from '../src/rendering/flight-camera.js';
import { createTransport } from '../src/rendering/transport.js';

const ground = await readModel('ground-crew.glb');
const point = object => object.getWorldPosition(new Vector3());

test('左右の返事で顔を下げ、撮影後や視点変更後に元の視点と姿勢を保つ', () => {
  const crew = createLaunchCrew(ground, 'ryukai', dressTeam);
  crew.update(launchProfile(1,0,23), 0);
  const camera = new PerspectiveCamera(76, .45, .02, 56000);
  camera.position.set(3, 2, -5);
  camera.lookAt(1, 0, 0);
  camera.updateMatrixWorld();
  const view = camera.matrixWorld.clone(), projection = camera.projectionMatrix.clone();
  const controls = new EventDispatcher(), motion = { matches:false };
  const { show } = crewCamera(camera, controls, motion);
  for (const wing of ['left','right']) {
    const { head } = crew.members[wing === 'left' ? 0 : 2];
    const initial = head.rotation.x;
    crew.answer(wing, .22);
    assert.ok(head.rotation.x < initial - .29);
    const direction = head.quaternion.clone();
    const mouth=head.morphTargetInfluences[3];
    const restore = show(crew,{ wing, seconds:1.07, answer:.22 });
    assert.ok(head.morphTargetInfluences[2] > .8);
    assert.ok(head.morphTargetInfluences[3] > .95);
    assert.ok(Math.abs(point(head).project(camera).y) < .3);
    restore();
    assert.ok(head.quaternion.equals(direction));
    assert.equal(head.morphTargetInfluences[3],mouth);
    assert.ok(camera.matrixWorld.equals(view) && camera.projectionMatrix.equals(projection));
    crew.answer('', 0);
  }
  controls.dispatchEvent({type:'start'});
  assert.equal(show(crew,{ wing:'left', seconds:1 }), undefined);
  show(crew,null);
  motion.matches = true;
  assert.equal(show(crew,{ success:true, seconds:1 }), undefined);
  assert.equal(crew.group.children.length, 3);
});

test('結果では3人が喜ぶか肩を落とし、リプレイ用の走者は動かさない', () => {
  const crew = createLaunchCrew(ground, 'qx25', dressTeam);
  crew.update(launchProfile(),Infinity);
  const camera = new PerspectiveCamera(38, .46);
  const { show } = crewCamera(camera, new EventDispatcher(), { matches:false });
  const hands = crew.members.map(m => point(m.arms[0].end));
  for (const success of [true,false]) {
    const restore = show(crew,{ seconds:1, success });
    const cast = crew.group.children.filter(c=>c.visible);
    assert.equal(cast.length, 3);
    for (const actor of cast) {
      const face = actor.getObjectByName('Head');
      const p = point(face).project(camera);
      assert.ok(Math.abs(p.x) < .8 && p.y > .2 && p.y < .8);
      assert.equal(face.morphTargetInfluences[2] > 0, success);
      const palms = ['L_ArmEnd','R_ArmEnd'].map(id=>point(actor.getObjectByName(id)));
      assert.equal(palms.some(p=>p.y > point(face).y-.04), success);
    }
    if (success) {
      const left = point(cast[0].getObjectByName('R_ArmEnd'));
      const centre = point(cast[1].getObjectByName('L_ArmEnd'));
      assert.ok(left.distanceTo(centre) < .13, 'two raised hands meet');
    }
    restore();
    assert.equal(crew.group.children.length, 3);
    assert.deepEqual(crew.members.map(m => point(m.arms[0].end)), hands);
  }
});

test('搬入開始時はパイロットと翼持ちの顔が縦画面内に並び、互いの方を向く', () => {
  const facility = new Group(), model = createAircraft();
  facility.add(model);
  const transport = createTransport(facility,ground,dressTeam);
  const session = {aircraftId:'ryukai',onDeck:{}};
  transport({model,session},.84,390/844,camera=>{
    camera.updateMatrixWorld();
    const actors = model.parent.children.filter(c => c.userData.crewSlot != null);
    const heads = [4,10].map(i => actors[i].getObjectByName('Head'));
    for (const [i,head] of heads.entries()) {
      const p = point(head), q = p.clone().project(camera);
      assert.ok(Math.abs(q.x)<.84 && Math.abs(q.y)<.5);
      const toward = point(heads[1-i]).sub(p).normalize();
      assert.ok(head.getWorldDirection(new Vector3()).negate().dot(toward) > .8);
      const ray = new Raycaster(camera.position, p.clone().sub(camera.position).normalize(), 0, p.distanceTo(camera.position));
      assert.equal(ray.intersectObject(model.getObjectByName('main-wing'), true).length, 0);
    }
  });
});

test('縦画面の機体選択と主翼設計では上反角最大でも左右の翼端がパネルの上に収まる', () => {
  for (const [width,height] of [[320,568],[390,844],[430,932]]) {
    const camera = new PerspectiveCamera();
    for (const span of [25.1,26.2,28,32.2]) {
      const editing = span===28, room = height*(editing?.57:.39);
      wingOverview(camera,new Vector3(),span,width,height,room,editing);
      for (const side of [-1,1]) for (const y of [1.4,3.9]) {
        const p = new Vector3(side*span/2,y,0).project(camera);
        assert.ok((1-Math.abs(p.x))*width/2 > (editing?30:15));
        assert.ok((1-p.y)*height/2 < room-20 && p.y < 1);
      }
    }
  }
});

test('縦画面で操縦者が前に寄っても液晶と庇の左右が収まる', () => {
  const custom = trainerModel()(aircraftProfile('custom',{seat:-60}));
  for (const aircraft of [createAircraft(),createQx25Aircraft(),custom]) {
    const facility = new Group(), modelBase = new Group();
    const canvas = Object.assign(new EventTarget(),{ clientWidth:390, clientHeight:844, style:{}, getRootNode(){return this;} });
    facility.add(modelBase);
    modelBase.add(aircraft);
    const panel = aircraft.getObjectByName('cockpit-display-mount');
    panel.scale.multiplyScalar(1.32);
    const rig = createFlightCamera({canvas,facility,modelBase,aircraft,reduceMotion:{matches:false},onViewChange(){}});
    rig.setAspect(390/844);
    rig.setView('pilot');
    for (const travel of [-.14,0,.14]) {
      aircraft.getObjectByName('pilot').userData.setBodyOffset(travel);
      aircraft.userData.poseMechanisms({t:1});
      rig.update();
      for (const x of [-.089,.089]) for (const y of [-.052,.052]) {
        const p = panel.localToWorld(new Vector3(x,y,.013)).project(rig.camera);
        assert.ok(Math.abs(p.x)<.97 && Math.abs(p.y)<.56);
      }
    }
  }
});

test('記録発表で跳ぶ前に腰を落とし、着地後も足が滑らない',()=>{
  const crew=createLaunchCrew(ground,'ryukai',dressTeam);
  crew.update(launchProfile(),Infinity);
  const camera=new PerspectiveCamera(38,.46);
  const {show}=crewCamera(camera,new EventDispatcher(),{matches:false});
  function pose(seconds,success=true){
    const restore=show(crew,{seconds,success});
    const actor=crew.group.children.filter(m=>m.visible)[2];
    const foot=point(actor.getObjectByName('L_LegEnd'));
    const hip=point(actor.getObjectByName('Torso'));
    restore();
    return {foot,hip};
  }
  const before=pose(0),crouch=pose(.4),peak=pose(.695),land=pose(.93);
  assert.ok(crouch.hip.y<before.hip.y-.06);
  assert.ok(peak.foot.y>before.foot.y+.1);
  assert.ok(land.hip.y<before.hip.y-.05);
  for(const p of [crouch,land,pose(1.9),pose(.695,false)])
    assert.ok(p.foot.distanceTo(before.foot)<.001);
});

test('点検は休止を挟んで繰り返し、設計や再表示で走者の姿勢を書き換えない',()=>{
  const crew=createLaunchCrew(ground,'ryukai',dressTeam);
  crew.update(launchProfile(),0);
  const current={crew,session:{aircraftId:'ryukai'}};
  const bay=new Group(),draw=workshopTeam(bay,true);
  const original=point(crew.members[0].head);
  assert.ok(draw(current,false,false,0));
  const head=bay.getObjectByName('Head');
  const start=point(head);
  assert.ok(!draw(current,false,false,10));
  assert.ok(draw(current,false,false,34));
  assert.ok(draw(current,false,false,3200));
  assert.ok(start.distanceTo(point(head))>.05);
  draw(current,false,false,6100);
  assert.ok(!draw(current,false,false,6700));
  assert.ok(draw(current,false,false,15100));
  draw(current,true,false,16000);
  assert.ok(!bay.getObjectByName('Head'));
  draw(current,false,true,16010);
  assert.ok(!draw(current,false,true,18500));
  assert.deepEqual(point(head),start);
  assert.deepEqual(point(crew.members[0].head),original);
});

test('着水後は救命浮環の内側で手を振り、縦横を変えても顔と手を記録盤より上に保つ', async()=>{
  const {recoveryScene}=await import('../src/rendering/recovery.js');
  const facility=new Group(),modelBase=new Group(),model=createQx25Aircraft();
  const crew=createLaunchCrew(ground,'qx25',dressTeam);
  crew.update(launchProfile(),Infinity);
  crew.members[1].root.position.set(1,0,3);
  facility.add(modelBase);
  modelBase.add(model);
  modelBase.position.set(8,-1,-320);
  const canvas=Object.assign(new EventTarget(),{clientWidth:390,clientHeight:844,style:{},getRootNode(){return this;}});
  const rig=createFlightCamera({canvas,facility,modelBase,aircraft:model,boat:{group:new Group()},waterContact:()=>true,
    preparing:()=>false,reduceMotion:{matches:false},onViewChange(){}});
  const update=recoveryScene(facility);
  const pickup=facility.children.at(-1);
  for(const first of [.45,1.78]){
    rig.setAspect(first);
    rig.setView('aircraft');
    rig.update();
    rig.startLandingCamera(true);
    for(const aspect of [first,1.78,.45]){
      rig.setAspect(aspect);
      rig.update();
      rig.camera.updateMatrixWorld();
      update({crew,model},modelBase,rig.camera,3.6);
      const root=pickup.children[1];
      assert.equal(root.position.x,0);
      assert.equal(root.position.z,0);
      for(const joint of ['Head','R_ArmEnd','L_ArmEnd']){
        const screen=point(root.getObjectByName(joint)).project(rig.camera);
        assert.ok(Math.abs(screen.x)<.92 && screen.y>0 && screen.y<.95, joint+' '+screen.toArray());
      }
    }
  }
  update({crew,model},modelBase,rig.camera,0);
  assert.equal(pickup.visible,false);
  assert.equal(model.getObjectByName('pilot').visible,true);
});

test('竜海の搬入開始から歩行に入るまで、全員の足首が連続して動く',()=>{
  const facility=new Group(), model=createAircraft();
  const transport=createTransport(facility,ground,dressTeam);
  facility.add(model);
  const current={model,session:{aircraftId:'ryukai',onDeck:{}}};
  const last=new Map();
  let peak=0;
  for(let frame=0;frame<=138;frame++) transport(current,frame/60,.46,()=>{
    for(const root of model.parent.children.filter(o=>o.userData.crewSlot!=null)){
      for(const name of ['L_LegEnd','R_LegEnd']){
        const bone=root.getObjectByName(name), p=point(bone);
        if(last.has(bone)) peak=Math.max(peak,p.distanceTo(last.get(bone)));
        last.set(bone,p);
      }
    }
  });
  assert.equal(last.size,22);
  assert.ok(peak>.03 && peak<.08, 'peak ankle displacement: '+peak);
});

test('仲間の肩を二度たたき、新記録の紙吹雪は撮影後に残さない',()=>{
  const crew=createLaunchCrew(ground,'ryukai',dressTeam);
  crew.update(launchProfile(),Infinity);
  const {show}=crewCamera(new PerspectiveCamera(38,.46),new EventDispatcher(),{matches:false});
  function gap(seconds){
    const restore=show(crew,{seconds,success:false});
    const [,middle,right]=crew.group.children.filter(c=>c.visible);
    const shoulder=point(middle.getObjectByName('R_ArmUpper'));
    const palm=right.getObjectByName('L_ArmEnd').localToWorld(new Vector3(0,0,-.04));
    restore();
    return palm.distanceTo(shoulder);
  }
  assert.ok(gap(.48)>.3 && gap(1.34)<.105 && gap(1.48)>.14 && gap(1.62)<.105);
  const confetti=()=>crew.group.children.some(p=>p.isInstancedMesh && p.count>0);
  for(const highlight of [true,false]){
    const restore=show(crew,{seconds:.93,success:true,highlight});
    assert.equal(confetti(),highlight);
    restore();
    assert.equal(confetti(),false);
  }
});

test('発進前の返事は手首の保持点を動かさず、指・胸・袖の形を撮影後に戻す',()=>{
  const crew=createLaunchCrew(ground,'ryukai',dressTeam);
  const crewLaunch=launchProfile(); crew.update(crewLaunch,0);
  const {show}=crewCamera(new PerspectiveCamera(38,.46),new EventDispatcher(),{matches:false});
  const actor=crew.members[0],arm=actor.arms[0];
  const weights=()=>[arm.end,arm.upper,actor.torso].map(p=>p.morphTargetInfluences.slice());
  const before=weights(), wrist=point(arm.end);
  const restore=show(crew,{wing:'left',seconds:.81});
  const during=weights();
  assert.ok(point(arm.end).distanceTo(wrist)<1e-6);
  during.forEach((value,i)=>assert.notDeepEqual(value,before[i]));
  restore();
  assert.deepEqual(weights(),before);
  const at=actor.handoff.at;
  crew.update(crewLaunch,at+.16);
  assert.ok(arm.end.morphTargetInfluences[0]>.8);
});

test('QX-25の両手は胴体の同じ側で上下に並び、左右の手のひらが内側を向く',()=>{
  const crew=createLaunchCrew(ground,'qx25',dressTeam);
  crew.update(launchProfile(),0);
  for(const actor of [crew.members[0],crew.members[2]]){
    const [a,b]=actor.arms.map(arm=>point(arm.end));
    assert.ok(Math.abs(a.y-b.y)>.12);
    for(const arm of actor.arms){
      const inward=new Vector3(0,-1,0).applyQuaternion(arm.end.quaternion);
      assert.ok(actor.side*inward.x<-.96);
      const offset=actor.side*(arm.end.position.x*actor.scale)+.58;
      assert.ok(offset>.23 && offset<.25);
    }
  }
});

test('重心移動でパイロットの袖と指の圧力が変わり、グリップは移動しない',async()=>{
  const {finishPilot}=await import('../src/rendering/people.js');
  for(const model of [createAircraft(),createQx25Aircraft()]){
    finishPilot(model);
    const pilot=model.getObjectByName('pilot');
    const grip=pilot.getObjectByName('grip-center');
    const hand=pilot.getObjectByName('hand')??pilot.getObjectByName('pilot-grip-skin');
    const sleeve=pilot.getObjectByName('upper-arm');
    const initial=point(grip);
    function pose(shift){
      pilot.userData.setBodyOffset(shift);
      assert.deepEqual(point(grip),initial);
      return [hand,sleeve].map(mesh=>mesh.morphTargetInfluences[0]);
    }
    const base=pose(0),pull=pose(-.08);
    assert.ok(pull[0]>base[0] && pull[1]>base[1]);
    assert.deepEqual(pose(0),base);
  }
});

test('記録発表で隣の腕が交差せず、ハイタッチの手は左右の順を保つ',()=>{
  const crew=createLaunchCrew(ground,'ryukai',dressTeam);
  crew.update(launchProfile(),Infinity);
  const camera=new PerspectiveCamera(38,.48);
  const {show}=crewCamera(camera,new EventDispatcher(),{matches:false});
  for(let i=0;i<=46;i++){
    const restore=show(crew,{seconds:i/20,success:true,highlight:true});
    const cast=crew.group.children.filter(c=>c.visible&&c.getObjectByName('Head'));
    function x(j,part){return point(cast[j].getObjectByName(part)).project(camera).x;}
    for(const part of ['ArmEnd','ArmLower']){
      assert.ok(x(0,'R_'+part)>x(1,'L_'+part),part+' high five '+i);
      assert.ok(x(1,'R_'+part)>x(2,'L_'+part)+.05,part+' wave '+i);
    }
    restore();
  }
});
