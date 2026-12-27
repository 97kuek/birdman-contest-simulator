import test from 'node:test';
import assert from 'node:assert/strict';
import {waterfront} from '../src/rendering/workshop/terrace.js';
import {Group,Color,Vector3,Box3} from 'three';
import {loadVenueModel} from '../src/rendering/authored-models.js';
import {bindWorkbenches,sightline} from '../src/rendering/workshop/clearance.js';

test('組立場で工具台越しに回り込んでも手前の背板だけを隠す',async()=>{
  const fixtures=await loadVenueModel('workshop');
  const count=()=>{
    let triangles=0,calls=0;
    fixtures.traverse(o=>{if(o.isMesh){triangles+=o.geometry.index.count/3;calls++;}});
    return {triangles,calls};
  };
  const before=count(),view=sightline();
  bindWorkbenches(fixtures,view,true);
  const after=count();
  assert.equal(before.triangles,after.triangles);
  assert.ok(before.calls-after.calls>=16);
  const left=fixtures.getObjectByName('drill-bench'),right=fixtures.getObjectByName('rib-bench');
  assert.ok(new Box3().setFromObject(left).max.x<-4);
  assert.ok(new Box3().setFromObject(right).min.x>4);
  const look=(x,y,z,expected,target=new Vector3(0,1.4,0))=>{
    view.update(new Vector3(x,y,z),target);
    assert.deepEqual([left.visible,right.visible],expected);
  };
  look(-8.85,3.15,-5.15,[true,true]);
  look(-7.4,1.75,6.1,[false,true]);
  look(6.2,1.6,5.05,[true,false]);
  look(6.2,6.5,5.05,[true,true]);
  look(3,1.45,2,[true,true],new Vector3(3.6,1.5,3));
  look(-8,1.75,.2,[true,true]);
});

test('艇庫とテラスは1組の外装と夜灯に統合し、全頂点と照明が有限座標を持つ',()=>{
  const park=new Group(),colour=new Color(0x637dba);
  const glow=waterfront(park,(group,tint,x,y,z,w,h,d)=>{
    assert.equal(group,park);
    assert.ok([tint,x,y,z,w,h,d].every(Number.isFinite));
    assert.ok(w>0 && h>0 && d>0);
  },colour);
  assert.equal(park.children.length,2);
  const outer=park.children.find(c=>c!==glow);
  assert.equal(outer.material.color,colour);
  assert.ok(outer.geometry.index.count<3*2000);
  for(const attribute of [...Object.values(outer.geometry.attributes),glow.instanceMatrix])
    assert.ok(attribute.array.every(Number.isFinite));
});
