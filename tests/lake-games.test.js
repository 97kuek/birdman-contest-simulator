import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextStamp, earnedStamps, lakeMatch, stampBook, landingBeat } from '../src/application/lake-games.js';
import { FlightRecords } from '../src/application/flight-records.js';
import { launchCue, wingShot, retryStart } from '../src/application/launch-sequence.js';
import { distanceCourse } from '../src/rendering/distance-course.js';
import { Group } from 'three';
import { pilotHint } from '../src/presentation/replay-note.js';

test('輪くぐりは距離の自己ベストに関係なく通過数で着水後の反応を決める',()=>{
  const beat = passed=>landingBeat({metres:450,personal:'improved',gates:{passed,total:3}},true,true);
  assert.equal(beat(1).success,false);
  assert.equal(beat(2).close,true);
  assert.equal(beat(3).highlight,true);
  assert.ok(beat(3).duration>beat(2).duration);
});

test('着水後のヒントは操縦方法に合わせて短く表示する',()=>{
  assert.equal(pilotHint('↑を早めに離そう','keys'),'↑を早めに離そう');
  assert.equal(pilotHint('→を早めに離そう','touch'),'指を早めに離そう');
});

const run = {aircraftId:'qx25',weather:'rain-easy',distance:300};
const memory = () => {
  const saved = new Map();
  return () => ({getItem:key=>saved.get(key) ?? null,setItem:(k,v)=>saved.set(k,v)});
};

test('2〜4人が1人1回、記録をcm単位で比較し同順位と無効試技を扱う',()=>{
  for (const n of [2,3,4]) {
    const game = lakeMatch(['', '青空', '湖','風'].slice(0,n));
    for (let i=0;i<n;i++) {
      assert.equal(game.current.id,i);
      assert.equal(game.done,false);
      game.submit(i > 1 ? undefined : 230+.001*i);
    }
    assert.equal(game.done,true);
    assert.equal(game.leader,230);
    const rows=game.standings();
    assert.deepEqual(rows.map(r=>r.place),[1,1,null,null].slice(0,n));
    assert.equal(rows[0].name,'1P');
    assert.throws(()=>game.submit(500));
  }
  assert.throws(()=>lakeMatch(['1人']));
});

test('対戦は0mを無効と区別し、最終飛行で逆転できる',()=>{
  const game=lakeMatch(['あ','い','う','え']);
  for(const d of [0,null,70.92,70.93]) game.submit(d);
  assert.deepEqual(game.standings().map(p=>p.name),['え','う','あ','い']);
  assert.deepEqual(game.standings().map(p=>p.place),[1,2,3,null]);
});

test('飛行スタンプは旧ベストを引き継ぎ重複しない。自作機は大会記録と分ける',()=>{
  const storage=memory(),records=new FlightRecords(storage);
  records.record(run);
  const book=stampBook(storage,records);
  assert.equal(book.owned.size,5);
  assert.deepEqual(book.record(run),[]);
  assert.deepEqual(book.record({...run,distance:645.16,aircraftId:'custom'}),['four','custom']);
  const reopened=stampBook(storage,records);
  assert.ok(reopened.owned.has('custom'));
  assert.deepEqual(reopened.record({...run,distance:645.15}),['winner']);
  assert.deepEqual(reopened.record({...run,distance:645.16}),['allTime']);
  assert.deepEqual(earnedStamps({...run,aircraftId:'ren'}),[]);
});

test('水面すれすれは連続区間だけを測る。保存が禁止されても遊べる',()=>{
  const storage=()=>{throw Error('private');};
  const book=stampBook(storage,new FlightRecords(storage));
  const samples=[0,20,25,35,50,70].map(pathLength=>({pathLength,bottomHeight:pathLength===25?1.3:.5}));
  assert.ok(!book.record({...run,samples}).includes('skim'));
  samples.push({pathLength:85,bottomHeight:.2});
  assert.deepEqual(book.record({...run,samples}),['skim']);
});

test('自己ベストと分析を残し、ゴースト用の機体姿勢は保存しない',()=>{
  const storage=memory(),records=new FlightRecords(storage);
  const samples=[0,.25,.5].map(t=>({t,height:5-t,right:2*t,forward:10*t,speed:10,heading:0,pitch:0}));
  const flight = {...run,tailRight:1,tailForward:300,samples};
  records.record(run,flight);
  records.record({...run,distance:299},{...flight,tailRight:8,distance:299});
  assert.equal(new FlightRecords(storage).bestMetres(run),300);
  assert.equal(storage().getItem('qx25.personal-best.cm.v1.rain-easy.ghost'),null);
  assert.ok(records.forRun(run).review.current);
});

test('距離の目印だけを表示し、飛行後に片付ける', t=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'document');
  t.after(()=>{if(old) Object.defineProperty(globalThis,'document',old); else delete globalThis.document;});
  const ctx={clearRect(){},beginPath(){},roundRect(){},fill(){},fillText(){},stroke(){},moveTo(){},lineTo(){},closePath(){}};
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  const facility=new Group();
  let next;
  const lake={setCourse(origin,radius){next=radius;}};
  const mark=distanceCourse(facility,{edgeRight:0,edgeForward:0,heading:0},100,false,lake);
  mark.update({t:.4,right:0,forward:2,height:4,distance:1},'pilot');
  const label=facility.children.find(c=>c.isSprite);
  assert.equal(facility.getObjectByName('best-flight'),undefined);
  assert.equal(label.position.z,-100);
  assert.equal(label.position.x,0);
  assert.equal(next,100);
  mark.dispose();
  assert.equal(next,undefined);
  assert.equal(facility.children.length,0);
});

test('確認カット、再挑戦のカウント、省モーションと好記録の着水時間',()=>{
  assert.equal(wingShot(1).wing,'left');
  assert.equal(wingShot(2.4).wing,'right');
  assert.equal(wingShot(3),null);
  assert.equal(launchCue(retryStart).label,'3');
  assert.equal(launchCue(retryStart+3).go,true);
  assert.equal(landingBeat({metres:'24.39'},true,true).duration,1.5);
  assert.equal(landingBeat({metres:204},true,true).duration,3);
  assert.ok(landingBeat({metres:320,personal:'improved'},true,true).duration > 4);
  assert.equal(landingBeat({metres:320,personal:'improved'},false,true).hold,0);
});

test('TTも結果の前にチームが反応し、途中着水・視差軽減ではカットを挟まない',()=>{
  const race=(timeTrial,motion=true)=>landingBeat({timeTrial},motion,true);
  const win=race({seconds:95,delta:-1,rounding:34,sprintFinish:true});
  assert.ok(win.success && win.highlight && win.perfect && win.lead>0);
  assert.ok(win.duration-win.lead>win.hold);
  const duel=race({seconds:95,rival:{score:91}});
  assert.ok(duel.close && !duel.success);
  const miss=race({seconds:null});
  assert.ok(!miss.success && !miss.lead && miss.duration<duel.duration);
  assert.equal(race({seconds:95},false).lead,0);
  assert.equal(race({seconds:95,delta:-.004}).highlight,false);
});

test('スタンプ帳は今回の機体と天候で達成できる目標を優先する',()=>{
  const owned=new Set(['first','hundred','two','three','four','skim']);
  const custom={aircraftId:'custom',weather:'day-easy'};
  assert.equal(nextStamp(owned,custom)[0],'custom');
  assert.equal(nextStamp(owned,{...custom,weather:'rain-easy'})[0],'storm');
  assert.equal(nextStamp(owned,{...custom,weather:'night-normal'})[0],'night');
  assert.equal(nextStamp(owned,{...custom,weather:'day-hard'})[0],'hard');
  owned.add('custom');
  for(const id of ['compact','light','improve']) {
    assert.equal(nextStamp(owned,custom)[0],id);
    owned.add(id);
  }
  assert.equal(nextStamp(owned,custom),undefined);
  assert.equal(nextStamp(owned,{...custom,aircraftId:'ryukai'})[0],'winner');
});

test('自作機の制約と同設計での上達を別々に表彰する',()=>{
  const run={distance:300,weather:'day-easy',aircraftId:'custom'};
  const trial={span:24,emptyMass:46,improvement:5000};
  const skill={manual:true};
  assert.ok(earnedStamps(run,{...trial,emptyMass:46.04},skill).includes('light'));
  assert.ok(!earnedStamps(run,{...trial,emptyMass:46.06},skill).includes('light'));
  assert.deepEqual(earnedStamps(run,trial,skill).slice(-3),['compact','light','improve']);
  assert.deepEqual(earnedStamps(run,{...trial,span:24.1,emptyMass:46.1,improvement:4999},skill),earnedStamps(run));
  assert.ok(!earnedStamps(run,trial,{manual:false}).includes('improve'));
  assert.ok(!earnedStamps({...run,aircraftId:'ryukai'},trial,skill).includes('compact'));
  assert.ok(landingBeat({trial,metres:300,personal:'below',best:35000},true,true).highlight);
});

test('輪の対戦は整数の最高得点で順位を決め、距離のスタンプとは分ける',()=>{
  const match=lakeMatch(['空','湖'],true);
  match.submit(320);
  match.submit(321);
  assert.ok(match.done);
  assert.throws(()=>match.submit(1000));
  assert.equal(match.standings()[0].name,'湖');
  assert.equal(match.format(match.leader),'321 点');
  const conditions={aircraftId:'qx25',weather:'day-normal',activity:'rings',distance:400};
  assert.equal(nextStamp(new Set(),conditions)[0],'ringFirst');
  assert.deepEqual(earnedStamps(conditions,null,null,{passed:4,total:4,centers:1,skim:40}),
    ['ringFirst','center','surface','ring-normal']);
});

test('最終手番の勝ち、負け、同順位、記録なしを区別する',()=>{
  for (const [last,won] of [[225,false],[350,true],[330,true],[undefined,false]]) {
    const match=lakeMatch(['1P','2P','3P'],true);
    match.submit(330); match.submit(220); match.submit(last);
    assert.equal(match.lastWon,won);
  }
});

test('聯のスタンプは難易度・旋回・終盤の加速・自己更新を完走時だけ判定する',()=>{
  const run={aircraftId:'ren',weather:'day-normal'};
  const frame={course:{trial:true},seconds:126,rounding:35,sprintFinish:true,delta:-.5};
  assert.deepEqual(earnedStamps(run,frame),['trial-normal','hairpin','sprint','rival']);
  assert.deepEqual(earnedStamps(run,{...frame,seconds:null}),[]);
  assert.deepEqual(earnedStamps(run,{...frame,rounding:36,sprintFinish:false,delta:null}),['trial-normal']);
  assert.equal(nextStamp(new Set(),run)[0],'trial-normal');
});
