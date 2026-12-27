import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lakeMatch, matchCall, turnGoal } from '../src/application/lake-games.js';
import { glideSkills, openingGain } from '../src/application/glide-skills.js';
import { createChaseCourse } from '../src/rendering/chase-course.js';

test('一人目の記録と逆転、同点の境界は1cm',()=>{
  const match=lakeMatch(['A','B','C','D']);
  const call=distance=>{
    const player=match.submit(distance);
    return matchCall(player,match.pilots.filter(p=>p!==player));
  };
  assert.deepEqual(call(24),{text:'最初の記録'});
  assert.equal(turnGoal(match),'24.01 m で逆転');
  assert.equal(call(24).text,'同点で首位！');
  assert.equal(call(24.01).lead,true);
  assert.equal(call(0).text,'首位まで 24.01 m');
});

test('引き起こしと安定巡航には操作が必要で、巡航の判定は失速すると途切れる',()=>{
  const s={speed:10,bank:0,bottomHeight:6,verticalSpeed:-.25};
  for(const pull of [0,1]){
    const observe=glideSkills(10);
    observe({...s,t:0,verticalSpeed:-1.2},pull);
    assert.equal(observe({...s,t:1.7},0)?.id,pull?'clean':undefined);
    observe({...s,t:2.8,stallExcess:.1},-pull);
    assert.equal(observe({...s,t:3.2},0),undefined);
    assert.equal(observe({...s,t:5.3},0)?.id,pull?'steady':undefined);
    assert.equal(observe({...s,t:9},0),undefined);
  }
});

test('水面すれすれは連続距離、離台の比較は5秒飛び切った試技だけ',()=>{
  const observe=glideSkills(11);
  const fly=(d,h)=>observe({speed:9,bank:0,bottomHeight:h,verticalSpeed:0,t:d/9,pathLength:d},0);
  fly(0,.3);fly(9,1.4);fly(12,.6);
  assert.equal(fly(25,.3),undefined);
  assert.equal(fly(28,.3).id,'skim');
  const trace=(cm,h,end=6)=>({cm,points:[[0,10],[3,h],[end,0]]});
  assert.match(openingGain(trace(6000,8),trace(5000,7)),/1.0 m/);
  assert.equal(openingGain(trace(6000,8),trace(3400,7,4)),undefined);
});

test('追走艇は結果で接近し、翼の外で停止する。リプレイの経路に干渉しない',()=>{
  const route=createChaseCourse();
  const path=[{right:0,forward:42,t:0,track:0,groundSpeed:9}];
  const start=route(path,4,null,0);
  const end=route(path,4,null,0,40);
  assert.ok(Math.abs(Math.hypot(end.right,end.forward-42)-20)<.1);
  assert.ok(end.speed<.01);
  assert.deepEqual(route(path,4,null,0),start);
  const midway=route(path,4,null,0,10);
  assert.ok(midway.speed>0 && midway.speed<=5);
  assert.deepEqual(createChaseCourse()(path,4,null,0,10),midway);
});
