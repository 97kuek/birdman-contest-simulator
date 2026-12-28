import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamSound, praiseFor, resultSound } from '../src/presentation/team-sound.js';
import { airframeResponse, lakeAirMix } from '../src/presentation/flight-sound.js';
import { aircraftDynamics, releaseState } from '../src/domain/aircraft-dynamics.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { launchProfile } from '../src/domain/launch.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

function recorder(load = async name => name) {
  const played = [];
  const node = () => ({ connect: next => next, disconnect() {} });
  const context = {
    currentTime: 0, state: 'running',
    createGain: () => ({ ...node(), gain: { setTargetAtTime() {} } }),
    createBiquadFilter: () => ({ ...node(), frequency: {} }),
    createStereoPanner: () => ({ ...node(), pan: {} }),
    createBufferSource: () => ({
      ...node(),
      start(when, start, length) {
        assert.ok(start >= 0 && start + length <= (this.buffer === 'praise' ? 6 : 5.18));
        this.when = when;
        this.offset = start;
        played.push(this);
      },
      stop() { this.stopped = true; },
    }),
  };
  return { context, played, team: teamSound(context, load) };
}

test('完走と滑空記録の発表が同じ拍手・実況を使い、失格・リプレイ後は祝わない', async () => {
  for(const [previous,highlight,call] of [['landing','','great'],['flight','personal','excellent'],['landing','perfect','unbelievable']]) {
    const {team,played} = recorder();
    const board = {outcome:'trial',highlight};
    team.update(previous,true);
    assert.equal(praiseFor(board),call);
    assert.ok(team.update('result',true,board)>1.4);
    await Promise.resolve();
    assert.deepEqual(played.map(s=>s.buffer),['cheer','praise']);
    assert.ok(played[0].when<played[1].when);
    team.update('replay',true);
    team.update('result',true,board);
    team.update('landing',true);
    team.update('result',true,{outcome:'miss'});
    await Promise.resolve();
    assert.equal(played.length,2);
  }
});

test('歓声チャンネルは節目にだけ反応し、100mごとに音量を変える', async () => {
  const requests = [];
  const {team,played,context:recorderClock} = recorder(async name=>{requests.push(name);return name;});
  for (const stage of ['transfer','align','countdown','flight']) team.update(stage,true);
  team.milestone('near');
  for (const mark of ['100','200','300','400']) {
    team.milestone(mark);
    await Promise.resolve();
    recorderClock.currentTime+=4;
  }
  assert.deepEqual(requests,Array(4).fill('cheer'));
  assert.equal(played.length,4);
});

test('近接した目標で歓声が重ならず、記録更新後の拍手は実飛行だけで鳴る', async () => {
  const {team,played,context} = recorder();
  team.update('flight', true);
  team.milestone('near');
  team.milestone('300');
  team.milestone('best');
  team.milestone('400');
  await Promise.resolve();
  assert.deepEqual(played.map(s => s.buffer), ['cheer']);
  context.currentTime = 4;
  team.milestone('400');
  await Promise.resolve();
  assert.equal(played[1].buffer, 'cheer');
  const score = {outcome:'scored', highlight:'personal'};
  team.update('landing', true);
  team.update('result', true, score);
  await Promise.resolve();
  assert.deepEqual(played.slice(2).map(s => s.buffer), ['cheer']);
  team.update('replay', true);
  team.milestone('300');
  team.update('result', true, score);
  await Promise.resolve();
  assert.equal(played.length, 3);
  assert.ok(played.every(s => s.stopped));
});

test('ミュート後や画面遷移後に遅れて届いた音声を再生しない', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const {team,played} = recorder(() => pending);
  team.update('flight', true);
  team.milestone('400');
  team.update('flight', false);
  finish('cheer');
  await pending;
  team.update('flight', false);
  team.milestone('near');
  team.update('landing', false);
  team.update('result', false, {outcome:'scored'});
  await Promise.resolve();
  assert.equal(played.length, 0);
});

test('音の変化は機速だけで決めず、失速余裕と荷重・体重移動の速さに追従する', () => {
  const base = {t:2, bodyShift:0, wing:{utilization:.32}, stallExcess:-4*rad};
  const next = {...base,t:2.05};
  const sound = s => airframeResponse(base, {...next,...s});
  assert.deepEqual(sound({}), {buffet:0,flex:0,slide:0});
  assert.equal(sound({t:.1,stallExcess:rad}).buffet, 0);
  assert.equal(sound({stallExcess:-rad}).buffet, .4);
  assert.equal(sound({stallExcess:rad}).buffet, 1);
  assert.ok(sound({bodyShift:.015}).flex>.9);
  assert.ok(sound({bodyShift:.015}).slide>.99);
  assert.ok(sound({bodyShift:-.015}).slide<-.99);
  assert.equal(sound({t:3,bodyShift:.1}).slide,0);
  assert.equal(sound({t:1,bodyShift:.1}).slide,0);
  assert.equal(sound({wing:{utilization:.38}}).slide,0);
  assert.ok(sound({wing:{utilization:.38}}).flex>.9);
  assert.equal(sound({t:3,bodyShift:.1}).flex, 0);
  assert.equal(sound({t:1,bodyShift:-.1}).flex, 0);
  assert.equal(sound({bodyShift:-.1,stallExcess:undefined}).flex, 0);
});

for (const id of ['ryukai','qx25']) {
  test(id + 'の左右翼の迎角のうち先に最大揚力に達する側で音の予兆を判定', () => {
    const profile = aircraftProfile(id), launch = launchProfile();
    const model = aircraftDynamics(profile.design,launch,{aircraftId:id,weather:'calm'});
    const state = {...releaseState(launch,true,false,profile),u:10,w:0,pitch:0};
    const excess = values => model.loadsAt({...state,...values},1).stallExcess;
    const trim = excess({});
    assert.ok(trim < 0);
    assert.ok(excess({pitch:-trim + rad}) > 0);
    assert.ok(excess({p:.12}) > trim);
    assert.ok(Math.abs(excess({p:.12}) - excess({p:-.12})) < 1e-9);
  });
}

test('輪くぐりは飛距離に関係なく全通過にだけ実況を一度入れる',async()=>{
  for (const gates of ['0','1','2','3']) {
    const {team,played} = recorder();
    const board = {gates,metres:'449',highlight:'personal',outcome:'scored'};
    assert.equal(praiseFor(board),gates==='3' ? 'excellent' : null);
    team.update('landing',true);
    team.update('result',true,board);
    team.update('result',true,board);
    await Promise.resolve();
    assert.equal(played.filter(s=>s.buffer==='praise').length,gates==='3' ? 1 : 0);
  }
});

test('記録に合わせて一声だけ拍手の後に鳴らし、再挑戦で止める', async () => {
  for (const [metres, call] of [[99,''],[199,''],[200,''],[300,'excellent'],[400,'unbelievable']]) {
    const board = { outcome:'scored', metres:String(metres) };
    assert.equal(praiseFor(board), call || null);
    const {team,played} = recorder();
    team.update('landing', true);
    const musicReturn = team.update('result', true, board);
    assert.ok(musicReturn >= .6 && musicReturn < 3);
    team.update('result', true, board);
    await Promise.resolve();
    assert.deepEqual(played.map(s=>s.buffer), call ? ['cheer','praise'] : ['cheer']);
    if (call) {
      assert.ok(played[1].when > played[0].when);
      assert.ok(played[1].when < musicReturn);
    }
    team.update('align', true);
    assert.ok(played.every(s=>s.stopped));
  }
  assert.equal(praiseFor({metres:110,highlight:'personal'}),'great');
  assert.equal(praiseFor({metres:99,highlight:'personal'}),null);
});

test('通常・好記録・自己ベスト・大会記録で拍手と発表音に強弱をつける',async()=>{
  const reactions = [{metres:'199.99'},{metres:'200'},{metres:'201',highlight:'personal'},
    {metres:'443',highlight:'winner2026'}].map(resultSound);
  for (let i=1;i<reactions.length;i++) {
    assert.ok(reactions[i].clap > reactions[i-1].clap);
    assert.ok(reactions[i].rate > reactions[i-1].rate);
  }
  assert.deepEqual(resultSound({metres:'646',highlight:'allTime'}),reactions.at(-1));
  const {team,played}=recorder();
  team.update('landing',true);
  team.deck({success:false});
  await Promise.resolve();
  assert.equal(played.length,0);
  team.deck({success:true,highlight:true,official:'winner2026'});
  await Promise.resolve();
  team.update('result',true,{outcome:'scored',metres:'443',highlight:'winner2026'});
  await Promise.resolve();
  assert.deepEqual(played.map(s=>s.buffer),['cheer','cheer','praise']);
  assert.ok(played[0].when < played[1].when && played[1].when < played[2].when);
  team.update('result',false,{outcome:'scored'});
  assert.ok(played.every(s=>s.stopped));
});

test('着水前に歓声を先走らせず、担当者の反応から記録発表へ一度だけつなぐ',async()=>{
  const {team,played}=recorder();
  team.update('flight',true);
  team.deck({success:true});
  team.update('landing',true);
  team.deck({close:true});
  await Promise.resolve();
  assert.equal(played.length,0);
  team.deck({success:true,highlight:true});
  team.deck({success:true,highlight:true});
  await Promise.resolve();
  assert.equal(played.length,1);
  team.update('result',true,{metres:'282.39',highlight:'personal',outcome:'scored'});
  await Promise.resolve();
  assert.ok(played[0].stopped);
  assert.deepEqual(played.map(clip=>clip.buffer),['cheer','cheer','praise']);
});

test('風音は風上に寄り、気流の上下を機体の昇降と区別し、水面の反射音は着水で消える',()=>{
  const s={headwind:1,crosswind:1.1,updraft:.12,verticalSpeed:-1,groundFactor:.42};
  const mix=(patch={},speed=10,skim=.8,wet=false)=>lakeAirMix({...s,...patch},speed,skim,wet);
  const right=mix(), left=mix({crosswind:-1.1});
  assert.ok(right.pan>0 && left.pan===-right.pan);
  assert.equal(right.gust,left.gust);
  assert.ok(right.draft>0 && mix({updraft:-.12}).draft<0);
  assert.equal(mix({crosswind:0,updraft:0}).gust,0);
  assert.ok(right.gust>mix({},5).gust);
  assert.ok(right.surface>mix({groundFactor:.75}).surface);
  assert.equal(mix({},10,0).surface,0);
  assert.equal(mix({},10,.8,true).surface,0);
});
