import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gliderPlans, gliderFragment, sharedGlider, changedSettings } from '../src/application/glider-plans.js';
import { trainerDesign, trainerSettings } from '../src/domain/trainer.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { designLoads } from '../src/domain/aircraft-dynamics.js';
import { preflightAdvice, spanHint, designHint } from '../src/presentation/design-advice.js';

function store() {
  const data=new Map([['custom.glider.v1','old draft']]);
  const storage={ getItem:key=>data.get(key)??null, setItem:(key,value)=>data.set(key,value) };
  return ()=>storage;
}

test('共有リンクは全寸法と配色だけを往復し、名前・成績・検索パラメータを含めない',()=>{
  const config=trainerDesign({mount:-45,seat:12,tailIncidence:-1.43,wall:.85,colors:{fin:'#1200bc'}});
  const hash=gliderFragment({...config,name:'匿名',distance:418.22});
  assert.match(hash,/^#glider=1\.[0-9a-f.-]+$/);
  assert.deepEqual(sharedGlider(hash),config);
  for(const [key,{min,max}] of Object.entries(trainerSettings)) {
    for (const value of [min,max]) {
      const d=trainerDesign({[key]:value});
      assert.deepEqual(sharedGlider(gliderFragment(d)),d);
    }
  }
});

test('不正な設計は補正・部分適用せずに破棄する',()=>{
  const hash=gliderFragment(trainerDesign());
  for(const invalid of [undefined,null,'',hash.slice(0,-1),hash+'0',hash+'\n',hash+'?x=3',
    hash.replace('=1.','=2.'),hash.replace('2510','3000'),hash.replace('2510','2511'),
    hash.replace('2510','-NaN'),hash.replace('2510','02510'),hash+'x'.repeat(4000)]) {
    assert.equal(sharedGlider(invalid),null);
  }
});

test('複数の設計は別タブでも共存し、前回飛んだ機体や同名の機体を書き換えない',()=>{
  const storage=store(), tabA=gliderPlans(storage), tabB=gliderPlans(storage);
  const d=trainerDesign({span:24});
  assert.equal(tabA.save('  旋風Ａ  ',d).persisted,true);
  d.span=25;
  assert.equal(tabB.save('旋風B',d).persisted,true);
  assert.ok(tabA.save('旋風A',d).error);
  assert.ok(tabA.save('\u202eabc',d).error);
  assert.ok(tabA.save(' ',d).error);
  assert.ok(tabA.save('標準機',d).error);
  assert.equal(tabA.save('旋風C',trainerDesign({span:26})).persisted,true);
  assert.deepEqual(tabB.entries.map(p=>p.design.span),[26,25,24]);
  tabB.remove('旋風C');
  assert.deepEqual(tabA.entries.map(p=>p.name),['旋風B','旋風A']);
  assert.deepEqual(changedSettings(...tabA.entries.map(p=>p.design)),[['翼幅','25 m','24 m']]);
  assert.equal(storage().getItem('custom.glider.v1'),'old draft');
});

test('機体別ベストは物理設定と風ごとに独立し、配色・目標速度だけの変更では引き継ぐ',()=>{
  const storage=store(), plans=gliderPlans(storage), d=trainerDesign();
  const run={aircraftId:'custom',weather:'day-easy',distance:123.456};
  plans.record(d,{...run,aircraftId:'ryukai'});
  plans.record(d,{...run,distance:NaN});
  assert.equal(plans.best(d,run.weather),null);
  plans.record(d,run);
  plans.record(d,{...run,distance:19});
  const loaded=gliderPlans(storage);
  assert.equal(loaded.best(d,run.weather),12346);
  assert.equal(loaded.best({...d,colors:{fin:'#ffffff'},designSpeed:12},run.weather),12346);
  assert.equal(loaded.best({...d,seat:1},run.weather),null);
  assert.equal(loaded.best({...d,tailIncidence:-.01},run.weather),null);
  assert.equal(loaded.best(d,'night-easy'),null);
});

test('ストレージが使えない場合でも設計と記録は同じタブで利用できる',()=>{
  const plans=gliderPlans(()=>{throw new Error('unavailable');});
  const d=trainerDesign();
  assert.equal(plans.save('試作',d).persisted,false);
  plans.record(d,{aircraftId:'custom',weather:'day-easy',distance:281.22});
  assert.equal(plans.best(plans.entries[0].design,'day-easy'),28122);
});

test('飛行前の案内は失速と操縦範囲の問題を分け、通常の翼幅変更は妨げない',()=>{
  const profile=d=>aircraftProfile('custom',d);
  assert.equal(preflightAdvice(profile({})),null);
  assert.equal(preflightAdvice(profile({span:28})),null);
  assert.equal(preflightAdvice(profile({designSpeed:7.1})).key,'designSpeed');
  assert.equal(preflightAdvice(profile({tailIncidence:-5})).key,'tailIncidence');
  assert.match(spanHint(profile({span:28}),trainerDesign()),/低速/);
  assert.match(spanHint(profile({span:23}),trainerDesign()),/軽く/);
});

test('主翼を前に移すと主翼から見た重心は後退し、搭乗位置を前に移すと前進する',()=>{
  const hint=(key,value)=>{
    const profile=aircraftProfile('custom',{[key]:value});
    return designHint(key,profile,designLoads(profile),trainerDesign());
  };
  assert.match(hint('seat',-30),/前へ 14.4 mm/);
  assert.match(hint('mount',-50),/主翼から見た重心は後ろへ 35.7 mm/);
  assert.match(hint('pilot',70),/9.1 m\/s/);
  assert.match(hint('tail',3.7),/重く.*戻りやすく/);
  assert.match(hint('boom',2.3),/前へ/);
});

test('他の変更を混ぜずに桁厚の影響を計算し、上反ゼロでは開始位置の効果を案内しない',()=>{
  const profile=aircraftProfile('custom',{span:28,wall:1.4});
  const flex=p=>designLoads(p).wing.leftTip;
  const before=aircraftProfile('custom',{span:28});
  const drop=Math.round(100*(flex(before)-flex(profile)));
  const effect=designHint('wall',profile,designLoads(profile),trainerDesign());
  assert.ok(effect.includes(drop+' cm減'));
  const straight=aircraftProfile('custom',{angle:0,joint:85});
  assert.match(designHint('joint',straight,designLoads(straight),trainerDesign()),/直線翼/);
  const outboard=aircraftProfile('custom',{joint:85});
  assert.match(designHint('joint',outboard,designLoads(outboard),trainerDesign()),/26 cm.*弱く/);
});
