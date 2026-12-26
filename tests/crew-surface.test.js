import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Mesh} from 'three';
import {sportKit} from '../src/rendering/crew-study/sport.js';
import {crewMotion} from '../src/rendering/crew-study/movement.js';
import {surface} from '../src/rendering/crew-study/surface.js';

test('12人の表面属性と変形は関節単位のまま、頂点・法線と対応する',()=>{
  for(let slot=0;slot<12;slot++){
    const kit=sportKit(slot);
    assert.equal(kit.size,14);
    const kinds=new Set();
    for(const g of kit.values()){
      const {position,finishData}=g.attributes;
      assert.equal(g.groups.length,0);
      for(const attr of [...Object.values(g.attributes), ...Object.values(g.morphAttributes).flat()]){
        assert.equal(attr.count,position.count);
        assert.ok(attr.array.every(Number.isFinite));
      }
      for(let i=0;i<position.count;i++)kinds.add(finishData.getZ(i));
    }
    assert.deepEqual(kinds,new Set(Object.values(surface)));
  }
});

test('瞬きと裾の持ち上がりは同じ形状を共有する別の人物に伝播しない',()=>{
  const kit=sportKit(3);
  const rig=()=>({head:new Mesh(kit.get('Head')),torso:new Mesh(kit.get('Torso'))});
  const a=rig(),b=rig();
  const move=crewMotion(a,0);
  move(.95,1);
  assert.deepEqual(a.head.morphTargetInfluences,[1,0,0,0]);
  assert.deepEqual(a.torso.morphTargetInfluences,[1,0,0,0,0]);
  assert.deepEqual(b.head.morphTargetInfluences,[0,0,0,0]);
  assert.deepEqual(b.torso.morphTargetInfluences,[0,0,0,0,0]);
  move(.2,0);
  assert.deepEqual(a.head.morphTargetInfluences,[0,0,0,0]);
  assert.deepEqual(a.torso.morphTargetInfluences,[0,0,0,0,0]);
});

test('指差しは人差し指を残してほかの指を曲げ、握りから開くまで同じ手の形状を使う',async()=>{
  const {grasp}=await import('../src/rendering/crew-study/hands.js');
  const {Vector3}=await import('three');
  const kit=sportKit(3);
  for(const name of ['L_ArmEnd','R_ArmEnd']){
    const hand=new Mesh(kit.get(name)),other=hand.clone(),arm={end:hand};
    const tips=()=>Array.from({length:5},(_,k)=>hand.getVertexPosition(
      hand.geometry.attributes.position.count-104*(4-k)-8,new Vector3()));
    const rest=tips();
    grasp(arm,1,0,1);
    const pointed=tips();
    assert.deepEqual(pointed[0],rest[0]);
    for(let k=1;k<5;k++)assert.ok(pointed[k].distanceTo(rest[k])>.026);
    grasp(arm,0,1);
    const fan=tips();
    assert.ok(fan[0].distanceTo(fan[3])>rest[0].distanceTo(rest[3])+.02);
    assert.equal(other.geometry,hand.geometry);
    assert.ok(other.morphTargetInfluences.every(x=>x===0));
  }
});

test('搬入専用の人物は面数を抑え、近景と同じ指と表情の操作を保つ',()=>{
  const full=sportKit(2,'custom'),wide=sportKit(7,'custom');
  const faces=kit=>[...kit.values()].reduce((n,g)=>n+g.index.count/3,0);
  assert.ok(faces(wide)<.6*faces(full));
  for(const [id,g] of full)assert.deepEqual(wide.get(id).morphAttributes.position?.map(a=>a.name),g.morphAttributes.position?.map(a=>a.name));
});
