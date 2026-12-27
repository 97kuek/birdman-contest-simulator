import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { EventDispatcher, Group, PerspectiveCamera, Quaternion, Triangle, Vector3 } from 'three';
import { crewCamera } from '../src/rendering/crew-camera.js';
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
import {createTransport,transportPose} from '../src/rendering/transport.js';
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

test('組立場の手上げで肘を曲げても内側の面が折り返さず、伸ばしても太さが戻る',()=>{
  const crew=createLaunchCrew(ground,'ryukai',dressTeam);
  const actor=athlete(compact,profile(0,'ren'))(crew.members[0]);
  for(const {upper,lower,sign} of actor.arms){
    upper.position.set(0,0,0);
    upper.quaternion.identity();
    upper.scale.setScalar(1);
    lower.position.set(0,-.315,0);
    lower.scale.setScalar(1);
    const {index,attributes:{position}}=lower.geometry;
    // Group the skin by rest section, omitting both sleeve and wrist tape.
    const loops=new Map();
    for(let i=0;i<position.count;i++) {
      const y=-position.getY(i);
      if(y<.17||y>.48)continue;
      if(!loops.has(y))loops.set(y,[]);
      loops.get(y).push(i);
    }
    assert.ok(loops.size>5);
    for(const angle of [0,90,120,145,0]){
      lower.quaternion.setFromAxisAngle(new Vector3(.9,0,sign*.4).normalize(),angle*Math.PI/180);
      actor.root.updateMatrixWorld(true);
      const points=[],radial=[];
      for(const ids of loops.values()){
        const center=new Vector3();
        for(const i of ids)center.add(points[i]=lower.getVertexPosition(i,new Vector3()));
        center.divideScalar(ids.length);
        for(const i of ids){
          const rest=Math.hypot(position.getX(i),position.getZ(i));
          radial[i]=points[i].clone().sub(center);
          const ratio=radial[i].length()/rest;
          assert.ok(ratio>(angle?.74:.92)&&ratio<1.09);
        }
      }
      for(let j=0;j<index.count;j+=3) {
        const a=index.getX(j),b=index.getX(j+1),c=index.getX(j+2);
        if(!points[a]||!points[b]||!points[c])continue;
        const normal=Triangle.getNormal(points[a],points[b],points[c],new Vector3());
        const outward=radial[a].clone().add(radial[b]).add(radial[c]).normalize();
        assert.ok(normal.dot(outward)>.25,angle+'°で肘の面がつぶれた');
      }
    }
  }
});

test('12人で髪型と体格、目元を作り分ける',()=>{
  const people=Array.from({length:12},(_,i)=>profile(i));
  for(const keys of [['style'],['shoulder','waist','girth'],['eyes','spacing','lift']]){
    assert.equal(new Set(people.map(p=>keys.map(key=>p[key]).join('/'))).size,12);
  }
});

test('搬入時は肩が上がり、肘と膝の中間の骨が曲げ角を二分し、掌が翼面に残る',()=>{
  const facility=new Group(),team=squad(compact,false),model=createAircraft();
  facility.add(model);
  let actors;
  const transport=createTransport(facility,ground,(members,id)=>{
    actors=members;
    team.dressTeam(members,id);
  });
  const current={model,session:{aircraftId:'ryukai',onDeck:{}}};
  const identity=new Quaternion();
  for(let i=0;i<=16;i++)transport(current,i/8,.48,()=>{
    facility.updateMatrixWorld(true);
    const {floor,z,pitch}=transportPose(i/8);
    for(const actor of actors.slice(2,10)){
      for(const {upper,lower} of [...actor.arms,...actor.legs]){
        const half=lower.getObjectByName('Bend').quaternion;
        assert.ok(Math.abs(2*half.angleTo(identity)-upper.quaternion.angleTo(lower.quaternion))<1e-5);
      }
      for(const {upper,end,sign,contactNormal,grip} of actor.arms){
        const rest=new Vector3(sign*.186,.45,0).applyMatrix4(actor.torso.matrix);
        assert.ok(upper.position.y>rest.y+.028);
        const pad=new Vector3(0,-.025,-.021).applyQuaternion(end.quaternion).add(end.position);
        const gap=.027+grip.clone().sub(pad).dot(contactNormal);
        assert.ok(Math.abs(gap)<.003);
      }
      for(const {end,planted} of actor.legs){
        const sole=end.geometry.attributes.position;
        if(!sole || !planted)continue;
        const point=new Vector3();
        let gap=Infinity;
        for(let j=0;j<sole.count;j++){
          point.fromBufferAttribute(sole,j).applyMatrix4(end.matrixWorld);
          gap=Math.min(gap,point.y-floor+(point.z-z)*Math.tan(pitch));
        }
        assert.ok(Math.abs(gap)<.0005);
      }
    }
  });
});

test('ハイタッチでは掌が合い、振り上げから引き戻しまで目元を隠さない',()=>{
  const crew=createLaunchCrew(ground,'ryukai',squad(compact).dressTeam);
  crew.update(launchProfile(),Infinity);
  const camera=new PerspectiveCamera(38,.48);
  const {show}=crewCamera(camera,new EventDispatcher(),{matches:false});
  for(let i=5;i<=44;i++){
    const restore=show(crew,{seconds:i/20,success:true,highlight:true});
    const cast=crew.group.children.filter(c=>c.visible&&c.getObjectByName('Head'));
    const screen=(part,y,z)=>{
      const p=part.localToWorld(new Vector3(0,y,z)).project(camera);
      return p.set(p.x*camera.aspect,p.y,0);
    };
    const palms=cast.slice(0,2).map((actor,j)=>{
      const eyes=screen(actor.getObjectByName('Head'),-.044,-.143);
      const hand=actor.getObjectByName(j?'L_ArmEnd':'R_ArmEnd');
      for(const z of [0,-.055,-.118])assert.ok(screen(hand,0,z).distanceTo(eyes)>.08);
      return hand.localToWorld(new Vector3(0,-.025,-.021));
    });
    if(i===20)assert.ok(palms[0].distanceTo(palms[1])<.002);
    restore();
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

test('待機中に左右の翼持ちと順に視線を交わし、発進時は保持点と表情を元に戻す',()=>{
  const crew=createLaunchCrew(ground,'ryukai',squad(compact,true).dressTeam);
  crew.update(launchProfile(1,0,24),0);
  const pose=()=>crew.members.map(({head,torso})=>[
    ...head.rotation.toArray(), ...head.morphTargetInfluences, ...torso.morphTargetInfluences,
  ]);
  const wrists=()=>crew.members.flatMap(m=>m.arms.map(a=>a.end.getWorldPosition(new Vector3())));
  const initial=pose(),held=wrists();
  crew.idle(1.44);
  const first=pose();
  assert.ok(first[0][1]<initial[0][1]-.4 && first[1][1]>initial[1][1]+.5);
  crew.idle(5.64);
  const second=pose();
  assert.ok(second[2][1]>initial[2][1]+.4 && second[1][1]<initial[1][1]-.5);
  assert.deepEqual(wrists(),held);
  crew.idle(1.44);
  assert.deepEqual(pose(),first);
  crew.answer('',0);
  assert.deepEqual(pose(),initial);
});

test('結果の役割が左右で入れ替わってもハイタッチと肩をたたく時刻は変わらない',()=>{
  const crew=createLaunchCrew(ground,'qx25',squad(compact,true).dressTeam);
  crew.update(launchProfile(),Infinity);
  const camera=new PerspectiveCamera(38,.46);
  const {show}=crewCamera(camera,new EventDispatcher(),{matches:false});
  for(const variant of [0,1,2]){
    const mirror=variant===2;
    const near=mirror?'L_':'R_',far=mirror?'R_':'L_';
    function distance(seconds,success){
      const restore=show(crew,{seconds,success,variant,perfect:success});
      const cast=crew.group.children.filter(c=>c.visible&&c.getObjectByName('Head'));
      const palm=(actor,side)=>actor.getObjectByName(side+'ArmEnd').localToWorld(new Vector3(0,-.025,-.021));
      const gap=success
        ? palm(cast[mirror?2:0],near).distanceTo(palm(cast[1],far))
        : palm(cast[mirror?0:2],far).distanceTo(cast[1].getObjectByName(near+'ArmUpper').getWorldPosition(new Vector3()));
      restore();
      return gap;
    }
    assert.ok(distance(.76,true)>.12);
    assert.ok(distance(1,true)<.002);
    assert.ok(distance(1.4,true)>.12);
    assert.ok(distance(1.62,false)<.095);
    assert.ok(distance(1.48,false)>.11);
    assert.ok(distance(1.34,false)<.095);
  }
});

test('惜しい着水の後、肩に触れられて仲間を見るときに指先が目元を隠さない',()=>{
  const crew=createLaunchCrew(ground,'ryukai',squad(compact,true).dressTeam);
  crew.update(launchProfile(),Infinity);
  const camera=new PerspectiveCamera(38,.46);
  const {show}=crewCamera(camera,new EventDispatcher(),{matches:false});
  for(const variant of [0,2])for(let frame=26;frame<=64;frame++){
    const restore=show(crew,{seconds:frame/30,success:false,close:true,variant,lead:.86});
    const middle=crew.group.children.filter(c=>c.visible)[1];
    const screen=(name,y,z)=>{
      const p=middle.getObjectByName(name).localToWorld(new Vector3(0,y,z)).project(camera);
      return p.set(p.x*camera.aspect,p.y,0);
    };
    const eyes=screen('Head',-.044,-.143);
    for(const name of ['L_ArmEnd','R_ArmEnd'])for(const z of [0,-.055,-.118]){
      const gap=screen(name,0,z).distanceTo(eyes);
      assert.ok(gap>.055,[variant,frame,name,gap].join('/'));
    }
    restore();
  }
});
