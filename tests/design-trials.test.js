import test from 'node:test';
import assert from 'node:assert/strict';
import { designTrials,trialClass,trialMark } from '../src/application/design-trials.js';
import { trainerDesign } from '../src/domain/trainer.js';
import { designGesture } from '../src/presentation/design-gesture.js';
import { glideNote, flyingSkills, controlSummary } from '../src/application/glide-review.js';

test('同条件の前の設計を、再飛行と再読み込み後にも比較できる',()=>{
  const data=new Map();
  const store=()=>({getItem:k=>data.get(k),setItem:(k,s)=>data.set(k,s)});
  const trials=designTrials(store);
  const a=trainerDesign(),b=trainerDesign({mount:15});
  const weather='day-easy';
  assert.equal(trials.record(a,{weather,distance:98.18}).delta,null);
  const result=trials.record(b,{weather,distance:123.43});
  assert.equal(result.change,2525);
  assert.match(result.delta.text,/主翼位置 中央 → 後15mm/);
  assert.equal(trials.record(b,{weather,distance:105}).change,null);
  const again=designTrials(store);
  assert.equal(again.previous(b,weather).cm,9818);
  assert.deepEqual(again.previous(b,weather).design,a);
  assert.equal(again.previous(a,weather).cm,10500);
  assert.equal(again.previous(a,'day-hard'),undefined);
  assert.equal(again.previous(b,'rain-easy'),undefined);
});

test('翼端を12px、上反角を17pxつかんでも最初の変化は1刻み程度に収まる',()=>{
  let delta,cancelled=false;
  const g=designGesture({begin(){},edit:d=>{delta=d;},cancel(){cancelled=true;},end(){}});
  g.down(1,{x:0,y:0,time:0},{id:'span',axis:{x:14,y:0},precise:true});
  g.move(1,{x:12,y:0,time:10});
  assert.ok(delta>.05 && delta<.15);
  g.move(1,{x:10,y:0,time:110});
  assert.ok(delta>0 && delta<.08);
  g.up(1,true);
  assert.ok(cancelled);
  g.down(1,{x:0,y:0,time:0},{id:'angle',axis:{x:0,y:-7},precise:true});
  g.move(1,{x:0,y:-17,time:10});
  assert.ok(delta>=.25 && delta<.6);
  g.up(1);
});

test('序盤の降下を立て直した後まで機首上げを勧めない',()=>{
  const samples=[{t:1,pitch:-.24,verticalSpeed:-2},{t:3,pitch:0,verticalSpeed:.1}];
  assert.match(glideNote({samples,inputs:[],turnInputs:[]}),/自然に回復/);
});

test('再設計で直近5種類を復元し、未飛行の編集でも直前の設計が残る',()=>{
  const data=new Map();
  const store=()=>({getItem:k=>data.get(k),setItem:(k,s)=>data.set(k,s)});
  const trials=designTrials(store),weather='rain-easy';
  for(const span of [22,23,24,25,26,27,25]) trials.record(trainerDesign({span}),{distance:span*10,weather});
  const fresh=designTrials(store);
  const list=(span,w=weather)=>fresh.history(trainerDesign({span}),w).map(row=>row.design.span);
  assert.deepEqual(list(28),[25,27,26,24,23]);
  assert.deepEqual(list(25),[27,26,24,23]);
  assert.deepEqual(list(25,'day-easy'),[]);
});

test('機体の自然回復と操作を区別し、安定した連続区間だけを計測',()=>{
  const samples=Array.from({length:10},(_,t)=>({t,speed:10,verticalSpeed:-.3,bottomHeight:.6,pathLength:t*10,bank:t===4?.5:0}));
  assert.match(controlSummary(flyingSkills({samples},10)),/無操舵/);
  const inputs=[{start:.2,end:.4,direction:.01},{start:1.2,end:2,direction:.5}];
  const skills=flyingSkills({samples,inputs},10);
  assert.equal(skills.pull,1.2);
  assert.equal(skills.low,40);
  assert.match(controlSummary(skills),/機首上げ 1.2秒後/);
});

test('輪くぐりの再設計で同じ風の得点を復元し、距離飛行と混ぜない',()=>{
  const data=new Map(), store=()=>({getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)});
  const trials=designTrials(store);
  const a=trainerDesign(),b=trainerDesign({mount:15});
  const weather=trialClass('day-easy',1);
  trials.record(a,{weather,distance:210,points:318});
  const trial=trials.record(b,{weather,distance:208,points:330});
  assert.equal(trial.change,12);
  assert.equal(trialMark(trial),'330点');
  const reloaded=designTrials(store);
  assert.equal(reloaded.previous(b,weather).points,318);
  assert.deepEqual(reloaded.history(b,trialClass('day-easy',2)),[]);
  assert.deepEqual(reloaded.history(b,'day-easy'),[]);
});
