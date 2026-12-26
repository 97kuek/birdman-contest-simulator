import { test } from 'node:test';
import assert from 'node:assert/strict';
import { designGesture, designAxis, alongAxis } from '../src/presentation/design-gesture.js';
import { PerspectiveCamera, Vector3 } from 'three';
import { wingOverview } from '../src/rendering/wing-overview.js';

function recorder() {
  const events=[];
  const actions=Object.fromEntries(['begin','edit','end','cancel','tap','rotate','zoom'].map(name=>
    [name,(...args)=>events.push([name,...args])]));
  return {gesture:designGesture(actions),events,names:()=>events.map(e=>e[0])};
}
const origin={x:32,y:58}, wing={id:'span',axis:{x:12,y:9}};

test('機体上の指ぶれはタップ、背景のスワイプは回転だけにする',()=>{
  const {gesture,events}=recorder();
  gesture.down(1,origin,wing);
  gesture.move(1,{x:36,y:60});
  gesture.up(1);
  gesture.down(2,origin);
  gesture.move(2,{x:40,y:60});
  gesture.up(2);
  assert.deepEqual(events,[['tap',wing],['rotate',8,2]]);
});
test('主翼は両端のどちらを外側へ引いても広がり、一回の動作で確定する',()=>{
  const points={span:[{x:30,y:30},{x:230,y:300}]};
  for (const side of [0,1]) {
    const axis=designAxis('span',side,points,{span:25});
    const sign=side?1:-1;
    assert.ok(alongAxis(axis,sign*20,sign*27)>2);
    assert.ok(Math.abs(alongAxis(axis,27,-20))<1e-6);
  }
  const {gesture,events,names}=recorder();
  gesture.down(1,origin,wing);
  gesture.move(1,{x:44,y:67});
  gesture.move(1,{x:56,y:76});
  gesture.up(1);
  gesture.up(1,true);
  assert.deepEqual(names(),['begin','edit','edit','end']);
  assert.deepEqual(events.slice(1,3).map(e=>e[1]),[1,2]);
});
test('ピンチへの切り替えでは編集を破棄し、片指を離した後も機体を動かさない',()=>{
  const {gesture,events,names}=recorder();
  gesture.down(1,origin,wing);
  gesture.move(1,{x:50,y:50});
  gesture.down(2,{x:50,y:100});
  gesture.move(2,{x:50,y:150});
  gesture.up(2);
  gesture.move(1,{x:130,y:60});
  gesture.up(1);
  assert.deepEqual(names(),['begin','edit','cancel','zoom']);
  assert.deepEqual(events[3],['zoom',2,{x:50,y:75,d:50},{x:50,y:100,d:100}]);
});
test('二本指で触れても部品選択せず、キャンセルの次は通常通り編集できる',()=>{
  const {gesture,names}=recorder();
  gesture.down(1,origin,wing);
  gesture.down(2,{x:58,y:40},wing);
  gesture.clear();
  gesture.down(3,origin,wing);
  gesture.move(3,{x:64,y:40});
  gesture.clear();
  gesture.down(4,origin,wing);
  gesture.up(4);
  assert.deepEqual(names(),['begin','edit','cancel','tap']);
});
test('縦画面の作業台では主翼が操作可能領域の対角を使い、上下の操作部に重ならない',()=>{
  for(const [w,h,panel] of [[320,568,205],[390,844,249],[430,932,272]]) {
    const camera=new PerspectiveCamera();
    const bottom=h-panel;
    wingOverview(camera,new Vector3(),28,w,h,bottom,true);
    const pts=[-1,1].map(sign=>new Vector3(sign*12.55,2.13,.36).project(camera));
    for(const p of pts) {
      const y=(1-p.y)*h/2;
      assert.ok(y>124 && y<bottom-22);
      assert.ok((1-Math.abs(p.x))*w/2>24);
    }
    assert.ok(Math.abs(pts[0].y-pts[1].y)*h/2>(bottom-110)*.58);
  }
});

test('押し下げると桁厚が増し、持ち上げると上反角と取付角が増す',()=>{
  for(const key of ['wall','angle','incidence','tailIncidence']) {
    const axis=designAxis(key,0,{},undefined);
    assert.ok(alongAxis(axis,0,key==='wall'?10:-10)>0);
    assert.equal(Math.abs(alongAxis(axis,10,0)),0);
  }
});

test('上部に余白がある端末でも、両翼を操作パネルと計測値の間に収める',()=>{
  const camera=new PerspectiveCamera();
  wingOverview(camera,new Vector3(),28,390,844,576,true,166);
  for(const direction of [-1,1]) for(const height of [1.4,3.9]) {
    const p=new Vector3(direction*14,height,.36).project(camera);
    assert.ok((1-p.y)*422>165 && (1-p.y)*422<554);
  }
});
