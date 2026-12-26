import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Group, Vector3 } from 'three';
import { readModel } from '../analysis/model-fixture.js';
import { launchProfile } from '../src/domain/launch.js';
import { createLaunchCrew } from '../src/rendering/crew.js';
import { reachHand } from '../src/rendering/crew-motion.js';
import { copyMember } from '../src/rendering/crew-model.js';
import { dressTeam } from '../src/rendering/crew-study/team.js';
import { athlete } from '../src/rendering/crew-study/carrier/athlete.js';
import { readAthlete } from '../src/rendering/crew-study/carrier/mesh.js';
import {squad} from '../src/rendering/crew-study/carrier/squad.js';
import {profile} from '../src/rendering/crew-study/carrier/profiles.js';
import {createAircraft} from '../src/rendering/aircraft.js';
import {createQx25Aircraft} from '../src/rendering/aircraft/qx25.js';
import {createTransport} from '../src/rendering/transport.js';
import {createChaseBoat} from '../src/rendering/chase-boat.js';
import {portrait} from '../src/rendering/crew-study/carrier/portrait.js';

const file = await readFile(new URL('../study/carrier/athlete.bin', import.meta.url));
const fit = athlete(readAthlete(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength)));
const ground = await readModel('ground-crew.glb');

function checkPose(actor) {
  actor.root.updateMatrixWorld(true);
  for (const {upper} of actor.arms) {
    assert.equal(upper.skeleton.bones[0],actor.torso);
    assert.equal(upper.skeleton.bones[1],upper);
    const w=upper.geometry.attributes.skinWeight;
    for(let i=0;i<w.count;i++)assert.ok(Math.abs(w.getX(i)+w.getY(i)-1)<1e-6);
  }
  for (const {upper,lower} of [...actor.arms,...actor.legs]) {
    lower.skeleton.update();
    assert.equal(lower.skeleton.bones[0],upper);
    assert.equal(lower.skeleton.bones[1],lower);
    assert.ok(lower.skeleton.boneMatrices.every(Number.isFinite));
    const p = new Vector3();
    for(let i=0;i<lower.geometry.attributes.position.count;i+=17) {
      lower.getVertexPosition(i,p);
      assert.ok(p.toArray().every(Number.isFinite));
      assert.ok(p.length()<.65);
    }
  }
}

test('試作の翼持ちは助走・手放し・制動で現行と同じ掌と足の位置を保つ',()=>{
  const current = createLaunchCrew(ground,'ryukai',dressTeam);
  const trial = createLaunchCrew(ground,'ryukai',dressTeam);
  const actor = fit(trial.members[0]), reference = current.members[0];
  assert.deepEqual(Object.keys(actor.head.morphTargetDictionary),['Blink','Gaze','Smile','Call','Sway']);
  for(const heading of [-30,0,30]) {
    const launch=launchProfile(1,0,heading);
    for(let i=0;i<42;i++){
      current.update(launch,i/12);
      trial.update(launch,i/12);
      checkPose(actor);
      for(const name of ['arms','legs']) for(const j of [0,1]) {
        assert.ok(actor[name][j].end.position.distanceTo(reference[name][j].end.position)<1e-6);
      }
    }
  }
  const copy=copyMember(actor);
  checkPose(copy);
  assert.notEqual(copy.arms[0].lower.skeleton, actor.arms[0].lower.skeleton);
});


const bytes=await readFile(new URL('../study/carrier/squad.bin',import.meta.url));
const compact=readAthlete(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length));

test('12人で髪型と体格、目元を作り分ける',()=>{
  const people=Array.from({length:12},(_,i)=>profile(i));
  for(const keys of [['style'],['shoulder','waist','girth'],['eyes','spacing','lift']]){
    assert.equal(new Set(people.map(p=>keys.map(key=>p[key]).join('/'))).size,12);
  }
});

test('スマホの運搬は顔の表情と手足の位置を保ち、全員合わせて10万三角形・40メッシュ以内',()=>{
  const facility=new Group(),team=squad(compact,true),model=createAircraft();
  facility.add(model);
  team.dressPilot(model,'ryukai');
  const transport=createTransport(facility,ground,team.dressTeam);
  const session={aircraftId:'ryukai',onDeck:{}};
  for(const time of [0,.12,.84,1.2,2.7,4.7]){
    transport({model,session},time,390/844,()=>{
      facility.updateMatrixWorld(true);
      const actors=model.parent.children.filter(o=>o.userData.crewSlot!=null);
      assert.equal(actors.length,11);
      assert.equal(actors[10].getObjectByName('Head').geometry,model.getObjectByName('sport-head').geometry);
      let count=0,triangles=0;
      for(const root of actors){
        assert.ok(root.getObjectByName('Head').morphTargetInfluences.every(Number.isFinite));
        root.traverse(node=>{
          if(node.isMesh && node.layers.mask){count++;triangles+=node.geometry.index.count/3;}
        });
        const body=root.getObjectByName('transport-kit');
        if(!body){assert.equal(root.userData.crewSlot,10);continue;}
        const pos=body.geometry.attributes.position,p=new Vector3(),ref=new Vector3(),ids=body.geometry.attributes.skinIndex;
        for(let i=0;i<pos.count;i+=13){
          body.getVertexPosition(i,p);
          const joint=body.skeleton.bones[ids.getX(i)];
          if(joint.name.endsWith('End')){
            ref.fromBufferAttribute(pos,i).applyMatrix4(joint.matrixWorld);
            assert.ok(ref.distanceTo(p.applyMatrix4(body.matrixWorld))<1e-5);
          }else assert.ok(p.length()<2.8);
        }
      }
      assert.ok(count<=40 && triangles<100000,[count,triangles].join('/'));
    });
  }
});

test('搭乗後も視点・操縦の支点を変更せず、複製・再設定で顔を増やさない',async()=>{
  const team=squad(compact,true);
  for(const id of ['ryukai','qx25','custom']){
    const plane=id==='qx25'?createQx25Aircraft():createAircraft();
    const eye=plane.getObjectByName('pilot-eye'),before=eye.position.clone();
    team.dressPilot(plane,id);team.dressPilot(plane,id);
    assert.deepEqual(eye.position,before);
    const h=plane.getObjectsByProperty('name','sport-head');
    assert.equal(h.length,1);
    assert.ok(h[0].geometry.attributes.position.array.every(Number.isFinite));
    const crew=createLaunchCrew(ground,id==='qx25'?id:'ryukai',actors=>team.dressTeam(actors,id));
    crew.update(launchProfile(1,0,0),0);
    assert.deepEqual(crew.members.map(a=>a.root.userData.crewSlot),[2,0,3]);
    crew.members.forEach(checkPose);
  }
  const boat=await readModel('chase-boat.glb.gz');
  createChaseBoat(boat);
  const head=team.dressHelmsman(boat);
  team.watchCourse(null,head,.25,.18);
  assert.ok(head.morphTargetInfluences.every(Number.isFinite));
});

test('近景・遠景とも髪の毛先まで全員の座標・色・表情が有限',()=>{
  for(const far of [false,true]){
    for(let slot=0;slot<12;slot++){
      const head=portrait(compact,profile(slot),far);
      for(const a of [...Object.values(head.attributes),...head.morphAttributes.position]){
        assert.ok(a.array.every(Number.isFinite),slot+'/'+far+'/'+a.name);
      }
    }
  }
});

test('両腕を下ろした姿勢では指が下を向き、掌が内側を向く',()=>{
  const member=fit(createLaunchCrew(ground).members[0]);
  member.torso.position.set(0,.827,0);
  member.torso.updateMatrix();
  for(const arm of member.arms){
    reachHand(arm,member.torso,new Vector3(arm.sign*.245,.693,-.066),true);
    const fingers=new Vector3(0,0,-1).applyQuaternion(arm.end.quaternion);
    const palm=new Vector3(0,-1,0).applyQuaternion(arm.end.quaternion);
    assert.ok(fingers.y<-.88);
    assert.ok(palm.x*arm.sign<-.90);
  }
});

test('QX-25は両側の押し手が胸を機体に向け、肘が胸の内側に入らない',()=>{
  const crew=createLaunchCrew(ground,'qx25',squad(compact).dressTeam);
  for(const angle of [-30,0,30]){
    const launch=launchProfile(1,0,angle);
    for(const t of [0,.12,.5,.8]){
      crew.update(launch,t);
      for(const member of [crew.members[0],crew.members[2]]){
        const arm=member.arms.find(a=>a.sign===member.side);
        const elbow=arm.lower.position.clone().applyMatrix4(member.torso.matrix.clone().invert());
        assert.ok(member.side*member.torso.rotation.y>.45);
        assert.ok(Math.hypot(elbow.x/.175,elbow.z/.13)>1,elbow.toArray().join('/'));
      }
    }
  }
});

test('上げた袖の接合部は全体格・両解像度で同じ頂点と法線を共有する',async()=>{
  const {raglan,sleeveRest}=await import('../src/rendering/crew-study/carrier/raglan.js');
  const {tailor}=await import('../src/rendering/crew-study/fabric.js');
  for(const far of [false,true])for(let slot=0;slot<12;slot++){
    const [body,left,right]=raglan(profile(slot),far);
    const kit=new Map([['Torso',body],['L_ArmUpper',left],['R_ArmUpper',right]]);
    for(const key of ['L_LegUpper','R_LegUpper'])kit.set(key,body.clone());
    if(!far)tailor(kit);
    const vertex=(g,i,key='position')=>new Vector3().fromBufferAttribute(g.attributes[key],i);
    const vertices=Array.from({length:body.attributes.position.count},(_,i)=>vertex(body,i));
    for(const s of [-1,1]){
      const rest=sleeveRest(s),g=s<0?left:right;
      let seams=0;
      for(let i=0;i<g.attributes.position.count;i++){
        if(g.attributes.skinWeight.getY(i)!==0)continue;
        const p=vertex(g,i).applyMatrix4(rest);
        const j=vertices.findIndex(v=>v.distanceTo(p)<1e-6);
        assert.notEqual(j,-1);
        assert.ok(vertex(g,i,'normal').transformDirection(rest).distanceTo(vertex(body,j,'normal'))<1e-5);
        for(const morph of body.morphAttributes.position??[])assert.ok(new Vector3().fromBufferAttribute(morph,j).length()<1e-6);
        seams++;
      }
      assert.ok(seams>=12);
    }
  }
});
