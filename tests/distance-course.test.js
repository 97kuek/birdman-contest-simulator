import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Group,Vector3} from 'three';
import {launchProfile} from '../src/domain/launch.js';
import {arcPoint,distanceCourse} from '../src/rendering/distance-course.js';
import {stamps} from '../src/application/lake-games.js';
import {seal} from '../src/presentation/flight-seal.js';

test('横風でも離台点からの半径を保ち、交点がない場合は表示しない',()=>{
  for(const degrees of [-30,-15,0,15,30]){
    const launch=launchProfile(1,0,degrees);
    for(const radius of [100,200,300,400,500,600,700]){
      const s={track:launch.heading+.12,right:19,forward:25};
      const {x,z,gap}=arcPoint(launch,s,radius);
      assert.ok(gap>0);
      assert.ok(Math.abs(Math.hypot(x-launch.edgeRight,z+launch.edgeForward)-radius)<1e-9);
      assert.ok(Math.abs(Math.atan2(x-s.right,-z-s.forward)-s.track)<1e-9);
    }
    assert.ok(arcPoint(launch,{right:109,forward:0,track:0},100).gap<=0);
  }
});

test('自己ベストの有無に関係なく尾端で目標を進め、終了時には水面から消す',t=>{
  const facility=new Group(), launch=launchProfile(1,0,25);
  facility.rotation.y=.54;facility.position.set(66,0,13);
  let label,course;
  const ctx=new Proxy({fillText:s=>{label=s;}},{get:(obj,key)=>obj[key]??(()=>{})});
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{delete globalThis.document;});
  const race=distanceCourse(facility,launch,348.61,false,{setCourse:(...args)=>{course=args;}});
  const fly=tailDistance=>race.update({tailDistance,distance:tailDistance+5,track:0,
    forward:launch.edgeForward+tailDistance+5,right:launch.edgeRight},'pilot');
  fly(0);
  assert.equal(label,'100 m');
  assert.deepEqual(course,[facility.localToWorld(new Vector3(launch.edgeRight,0,-launch.edgeForward)),100,0]);
  fly(99.99);
  assert.equal(course[1],100);
  assert.equal(facility.children[0].visible,false);
  fly(100);fly(98);
  assert.equal(label,'200 m');
  fly(300);
  assert.equal(label,'自己ベスト 348.61 m');
  assert.deepEqual(course.slice(1),[400,348.61]);
  fly(348.62);
  assert.equal(label,'400 m');
  assert.deepEqual(course.slice(1),[400,0]);
  race.dispose();
  assert.deepEqual(course,[null]);
  assert.equal(facility.children.length,0);
});

test('飛行スタンプ全種の印面を重複なく描ける',()=>{
  const prints=stamps.map(([id])=>seal(id));
  assert.equal(new Set(prints).size,stamps.length);
  assert.ok(prints.every(s=>!s.includes('undefined')));
});

import { courseFleet } from '../src/rendering/course-fleet.js';
import { rescueHull } from '../src/rendering/marine-gear.js';
import { inspectionTools } from '../src/rendering/workshop/tools.js';

test('機首を左右30°まで振っても係留ブイと応援艇は桟橋に対して動かない',()=>{
  const facility=new Group(), fleet=courseFleet(facility);
  facility.rotation.y=1.13;
  const root=facility.children[0];
  let anchors;
  for(const heading of [0,30,-30,15,-15]){
    const launch=launchProfile(1,0,heading);
    fleet.update({right:launch.edgeRight,forward:launch.edgeForward,heading:launch.heading},.5);
    const visible=root.children.filter(m=>m.visible);
    assert.equal(visible.length,3);
    const current=visible.map(m=>m.getWorldPosition(new Vector3()).toArray());
    anchors??=current;
    assert.deepEqual(current,anchors);
    for(const mesh of visible.filter(m=>m.name==='係留ブイ'))
      assert.ok(Math.abs(mesh.position.length()-100)<1e-8);
  }
  fleet.dispose();
  assert.equal(facility.children.length,0);
});

test('翼に近い目印だけを退避し、夜灯と波の姿勢は再生位置で再現する',()=>{
  const facility=new Group(), fleet=courseFleet(facility), root=facility.children[0];
  const waves={support:({right},time)=>({height:.01*right,along:.03*time,across:-.01})};
  const draw=()=>fleet.update({right:0,forward:60},.5,true,waves);
  draw();
  const station=root.children.find(m=>m.visible && m.position.x===18 && m.position.z>-100);
  assert.ok(station.children[0].visible);
  assert.equal(station.position.y,.18);
  assert.ok(station.rotation.x>0);
  const weights=station.morphTargetInfluences.slice();
  fleet.update({right:18,forward:97},1);
  assert.equal(station.visible,false);
  assert.ok(root.children.some(m=>m.visible && m.position.x===-18));
  fleet.update({right:0,forward:401},1);
  draw();
  assert.deepEqual(station.morphTargetInfluences,weights);
  assert.equal(station.position.y,.18);
  fleet.visible=false;
  assert.equal(root.visible,false);
  fleet.dispose();
});

test('救助艇と工具の頂点、面、色を検査し、点検道具は各チームで形状を共有する',()=>{
  const tools=inspectionTools();
  assert.equal(tools.chest.geometry,inspectionTools().chest.geometry);
  for(const mesh of [tools.chest,tools.board,rescueHull()]){
    const g=mesh.geometry;
    assert.ok(g.index.count>0 && g.index.count<36000);
    assert.equal(g.attributes.position.count,g.attributes.color.count);
    assert.ok(g.attributes.position.array.every(Number.isFinite));
  }
});
