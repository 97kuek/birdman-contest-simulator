import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BufferGeometry,Float32BufferAttribute,Group,Mesh,MeshBasicMaterial,Vector3} from 'three';
import {prepareLakeRelief} from '../src/rendering/terrain/lake-relief.js';
import {lips} from '../src/rendering/crew-study/articulation.js';
import {pickupPoint} from '../src/rendering/recovery.js';
import {regatta} from '../src/rendering/regatta.js';
import {watchCourse} from '../src/rendering/crew-study/team.js';
import {sportKit} from '../src/rendering/crew-study/sport.js';

test('返事の口は中央が開き、笑顔でも左右の口角と歯・舌の境界がつながる',()=>{
  for(const seed of [0,1,2,3]){
    const {mesh,call,smile}=lips(seed);
    const base=mesh.attributes.position;
    const stride=base.count/5;
    const at=(i,mood,voice)=>new Vector3().fromBufferAttribute(base,i)
      .addScaledVector(new Vector3().fromArray(smile,i*3),mood)
      .addScaledVector(new Vector3().fromArray(call,i*3),voice);
    for(const mood of [-1,0,1])for(const voice of [0,.3,1]){
      for(let i=1;i<5;i++)for(let j=0;j<stride;j+=2){
        assert.deepEqual(at(i*stride+j,mood,voice),at((i-1)*stride+j+1,mood,voice));
      }
      const gap=j=>at(stride+j,mood,voice).y-at(4*stride+j,mood,voice).y;
      assert.ok(gap(0)<.001 && gap(stride-2)<.001);
      assert.ok(Math.abs(gap(stride/2-1)-voice*.029)<.001);
    }
  }
});

test('左右確認ではパイロットの視線のみを切り替え、艇の操舵手とは瞬きをずらす',()=>{
  const pilot=new Mesh(sportKit(10).get('Head')),driver=new Mesh(sportKit(11).get('Head'));
  const before=pilot.quaternion.clone();
  watchCourse(pilot,driver,0,0,'left');
  assert.equal(pilot.morphTargetInfluences[1],-1);
  watchCourse(pilot,driver,0,0,'right');
  assert.equal(pilot.morphTargetInfluences[1],1);
  watchCourse(pilot,driver,1.1,0);
  assert.equal(pilot.morphTargetInfluences[0],1);
  assert.equal(driver.morphTargetInfluences[0],0);
  assert.ok(pilot.quaternion.equals(before));
});

test('回収時のパイロットは機首の前に浮き、機体の傾きにかかわらず水面上に留まる',()=>{
  const base=new Group();
  base.position.set(19,-1.8,-260);
  base.rotation.set(.6,-Math.PI/2,.2,'YXZ');
  const point=pickupPoint(new Vector3(),base);
  assert.ok(Math.abs(point.x-23.9)<1e-5);
  assert.equal(point.z,-260);
  assert.equal(point.y,.035);
});

test('山は遠景だけを強調し描画区画の上限を更新、二重適用も防ぐ',()=>{
  const g=new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute([40,127,0,24000,19,0,24000,640,800],3));
  g.setIndex([0,1,2]);
  g.computeVertexNormals();
  g.userData.terrainRanges={stride:3,bounds:[40,19,0,24000,640,800]};
  const part=new Mesh(g,new MeshBasicMaterial());
  part.material.userData={relief:true,lakeHaze:true};
  prepareLakeRelief(part);
  const p=g.attributes.position;
  assert.equal(p.getY(0),127);
  assert.equal(p.getY(1),19);
  const high=p.getY(2);
  assert.ok(high>640 && high<=g.userData.terrainRanges.bounds[4]);
  prepareLakeRelief(part);
  assert.equal(p.getY(2),high);
});

test('帆船は正面に間隔をあけ、反射にも一括描画する',()=>{
  const fleet=regatta();
  const {position,normal}=fleet.geometry.attributes;
  assert.equal(fleet.children.length,0);
  assert.ok(fleet.layers.isEnabled(1));
  assert.ok(normal.array.every(Number.isFinite));
  for(let i=0;i<position.count;i++){
    assert.ok(Math.abs(position.getX(i))>100);
    assert.ok(position.getZ(i)<-820);
  }
});
