import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trialFor} from '../src/domain/time-trial.js';
import {ghostPace} from '../src/application/trial-ghost.js';
import {raceSplits} from '../src/application/race-splits.js';
import {trialReview} from '../src/application/trial-review.js';
import {chartWindow,drawRenGps,gpsRoute} from '../src/rendering/aircraft/ren-gps.js';
import {turnSweep} from '../src/domain/trial-turn.js';
import {sprintBudget,trialPace} from '../src/domain/ren-practice.js';
import {leaderboard} from '../src/application/competition.js';
import {raceHud} from '../src/presentation/race-hud.js';
import {setupCaptions} from '../src/presentation/captions.js';

const easy=trialFor('day-easy');

function setupRace(t,route=easy) {
  const nodes=new Map();
  const events=[];
  const el=id=>{
    if(!nodes.has(id)) nodes.set(id,{
      append(){},replaceChildren(){},querySelector:el,dataset:{},style:{setProperty(k,v){this[k]=v;}},
      setAttribute(k,v){this[k]=v;},toggleAttribute(k,v){this[k]=v;},
    });
    return nodes.get(id);
  };
  globalThis.document={getElementById:el,createElement:()=>el('effect'),dispatchEvent:e=>events.push(e)};
  globalThis.matchMedia=()=>({matches:false});
  const captions=setupCaptions();
  t.after(()=>{captions.clear();delete globalThis.document;delete globalThis.matchMedia;});
  const hud=raceHud({load(){},delta(){}},captions);
  hud.begin(route,{aircraftId:'ren'});
  return {hud,captions,el,details:type=>events.filter(e=>e.type===type).map(e=>e.detail)};
}

test('陸への警告が出ている間は旋回のホーンだけを鳴らし、見えない指示を読まない',t=>{
  const {hud,captions,el,details}=setupRace(t);
  const sample={courseId:easy.id,courseLeg:1,splits:[{elapsed:12}],t:12,right:20,forward:easy.line,track:0,bank:0};
  hud.update(sample);
  captions.show('岸が近い！');
  hud.update({...sample,t:40,forward:easy.buoy,turnSide:1});
  assert.equal(el('commentary-text').textContent,'岸が近い！');
  assert.equal(details('trial-cue').at(-1).cue,'turn');
  assert.equal(details('trial-cue').at(-1).title,'');
});

test('区間をまたいだ案内と回復中の古い指示を消し、リプレイにもポールの目印を残す',t=>{
  const {hud,captions,el,details}=setupRace(t);
  const state={courseId:easy.id,courseLeg:1,splits:[{elapsed:12}],t:12,right:20,forward:easy.line,track:0,bank:0};
  captions.show('左に戻して水平に！',1750,'','guide');
  hud.update(state);
  assert.equal(el('commentary-text').textContent,'スタート！');
  captions.show('いったん温存！',1750,'','guide');
  hud.update({...state,t:15,recovering:true},'empty');
  assert.equal(el('commentary').hidden,true);
  hud.update({...state,t:40,forward:easy.buoy,turnSide:1});
  assert.equal(el('race-metres').textContent,'左旋回');
  assert.equal(el('race-hud')['data-counterclockwise'],true);
  assert.equal(el('race-hud').style['--turn-sweep'],'0deg');
  assert.equal(details('trial-cue').at(-1).direction,-1);
  hud.update({...state,t:41,forward:easy.buoy+6,turnSide:1,bank:-.11},null,-1);
  assert.equal(el('commentary-text').textContent,'離して！');
  hud.update({...state,t:41.5,forward:easy.buoy+9,turnSide:1,bank:-.12},null,-1);
  assert.equal(el('commentary-text').textContent,'離して！');
  assert.equal(details('trial-cue').filter(e=>e.cue==='release').length,1);
  hud.update({...state,t:52,right:0,forward:easy.buoy+40,turnSide:1,bank:-.12,track:-Math.PI/2});
  assert.equal(el('race-hud').style['--turn-sweep'],'90deg');
  assert.equal(details('trial-cue').at(-1).cue,'half');
  hud.stage('replay',true);
  assert.equal(el('course-pins').hidden,false);
  hud.stage('replay',false);
  assert.equal(el('course-pins').hidden,true);
});
test('中級の復路は残り250・150 mと表示して100・200 mの区間音を一度ずつ鳴らす',t=>{
  const route=trialFor('day-normal');
  const {hud,details}=setupRace(t,route);
  const state={courseId:route.id,courseLeg:2,splits:[{elapsed:12},{score:52}],right:40,turnSide:-1,track:Math.PI,bank:0};
  for (const d of [0,100,101,200,201]) hud.update({...state,forward:route.buoy-d,t:64+d/10});
  assert.deepEqual(details('trial-cue').filter(e=>e.cue==='split').map(e=>[e.leg,e.title]),[[2,'残り 250 m'],[2,'残り 150 m']]);
  assert.deepEqual(details('flight-milestone'),['100','200']);
});
test('左右どちらから回っても、機首方位だけでGPSの折り返しは進まない',()=>{
  for(const side of [-1,1]) {
    const arc=(right,ahead)=>turnSweep({right:right*side,forward:easy.buoy+ahead,track:Math.PI},easy,side);
    assert.equal(arc(40,0),0);
    assert.equal(arc(0,40),Math.PI/2);
    assert.equal(arc(-40,0),Math.PI);
  }
});
test('GPSは青旗の外やブイの同じ側へ戻る予測線だけを警告色にする',()=>{
  const heading=(courseLeg,right,turnSide=0)=>{
    const strokes=[];
    const ctx=new Proxy({stroke(){strokes.push(this.strokeStyle);}},{get:(obj,key)=>obj[key]??(()=>{})});
    const forward=courseLeg===0 ? easy.line-45 : courseLeg===1 ? easy.buoy+45 : easy.line+45;
    const s={courseId:easy.id,courseLeg,right,forward,track:courseLeg===0?0:Math.PI,groundSpeed:8,turnSide};
    drawRenGps(ctx,s,{},0,null,gpsRoute(s,null,'ren'),null,false,()=>{});
    return strokes.includes('#ff9566');
  };
  for (const side of [1,-1]) {
    for(const leg of [0,2]) {
      assert.equal(heading(leg,side*139),false);
      assert.equal(heading(leg,side*141),true);
    }
    assert.equal(heading(1,side*35,side),true);
    assert.equal(heading(1,-side*35,side),false);
    assert.equal(heading(1,-side,side),true);
  }
});
test('ラストスパートの合図に加速ボタンを同期し、押したらすぐ強調を止める',t=>{
  const {hud,el}=setupRace(t);
  const state={courseId:easy.id,courseLeg:2,splits:[{elapsed:10},{score:40}],turnSide:-1,forward:175,
    right:0,track:Math.PI,bank:0,groundSpeed:8,bottomHeight:6,reserve:sprintBudget/2,effort:trialPace('ren').cruise};
  hud.update({...state,t:60});
  hud.update({...state,t:63});
  const pedals=el('pedal-controls');
  assert.equal(el('commentary-text').textContent,'ここから加速！');
  assert.equal(el('[data-pedal=sprint]')['data-invite'],true);
  pedals.dataset.pace='sprint';
  hud.update({...state,t:63.1});
  assert.equal(el('[data-pedal=sprint]')['data-invite'],false);
  hud.update({...state,t:67,reserve:250,effort:trialPace('ren').sprint});
  assert.equal(el('[data-pedal=rest]')['data-invite'],true);
  hud.update({...state,t:68,recovering:true},'empty');
  assert.equal(el('[data-pedal=rest]')['data-invite'],false);
});
test('ゴーストの往路と復路を混同せず旋回中は秒差を隠す',()=>{
  const pace=ghostPace(t=>({forward:easy.line+10*Math.min(t,42-t,20)}),easy,42,2);
  const sample={forward:easy.line+150,courseLeg:1};
  assert.equal(pace(sample,14.25),-.75);
  assert.equal(pace({...sample,turnSide:1},21),undefined);
  assert.equal(pace({...sample,courseLeg:2},28),1);
  assert.equal(pace({...sample,courseLeg:2,forward:easy.buoy},22),0);
  assert.equal(pace({...sample,courseLeg:3},42),undefined);
});
test('名大TTと聯の自己ベスト、ゴースト、ローカル順位を別々に扱う',()=>{
  const mem=new Map();
  const store=()=>({getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)});
  const records=leaderboard(store), runs=raceSplits(store);
  const ren={aircraftId:'ren',weather:'day-easy',courseId:easy.id};
  const nu={...ren,aircraftId:'nagoya'};
  assert.equal(runs.load(ren),undefined);
  runs.save({...ren,courseTime:83,splits:[0,48,83].map(score=>({score}))});
  records.add(ren,83,0);
  records.add(nu,75,0);
  assert.equal(runs.load(nu),undefined);
  assert.equal(runs.load(ren),83);
  assert.deepEqual(records.read(ren).map(r=>r.cs),[8300]);
  assert.deepEqual(records.read(nu).map(r=>r.cs),[7500]);
});
test('結果のタイム短縮は改善が最も大きい区間に結びつける',()=>{
  const last={turnAt:24,courseTime:74,splits:[10,54,84].map(elapsed=>({elapsed}))};
  const report=trialReview({duration:89,samples:[last]},{score:79,turnAt:25,splits:[0,49,79]});
  assert.equal(report.highlight,'旋回で 4.0 秒短縮');
  assert.equal(report.moment.title,'旋回');
  assert.deepEqual(report.sections.map(s=>s.gain),[1,4,0]);
  const miss=trialReview({duration:7,samples:[{splits:[],courseLeg:0}]});
  assert.equal(miss.moment.title,'離台');
  assert.match(miss.advice,/青旗/);
});
test('GPSは旋回で拡大し、最大の横ずれでも機体とポールを表示範囲に保つ',()=>{
  for(const level of ['easy','normal','hard']) {
    const route=trialFor('day-'+level), scale=336/(route.buoy+320);
    for(const right of [-229,0,229]){
      const sample={forward:route.buoy,right};
      const {x,y,zoom}=chartWindow(route,sample,scale);
      assert.ok(zoom>1.5);
      assert.ok(x<=0 && y<=0 && 360*zoom+x>=360 && 384*zoom+y>=384);
      for(const r of [0,right]){
        const px=(180+scale*r)*zoom+x;
        assert.ok(px>10 && px<350);
      }
    }
  }
});
