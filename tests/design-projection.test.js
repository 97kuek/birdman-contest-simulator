import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trainerDesign } from '../src/domain/trainer.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { designLoads } from '../src/domain/aircraft-dynamics.js';
import { trainerTailTrim } from '../src/domain/trainer-trim.js';
import { glideForecast, glideComparison, glideEnds } from '../src/presentation/design-advice.js';

const solve=design=>{
  const p=aircraftProfile('custom',trainerDesign(design));
  const target=trainerTailTrim(p);
  return {p,target,forecast:glideForecast(target,designLoads(p))};
};

test('翼を伸ばした予想滑空は変更前と同じ設計速度・尾翼調整の滑空比から求める',()=>{
  const base=solve({span:24}), longer=solve({span:26});
  assert.equal(base.p.trainer.designSpeed,longer.p.trainer.designSpeed);
  assert.equal(base.target.reason,undefined);
  assert.equal(longer.target.reason,undefined);
  assert.equal(base.forecast.ratio,base.target.glideRatio);
  assert.equal(longer.forecast.ratio,longer.target.glideRatio);
  const {change,text}=glideComparison(longer.forecast,base.forecast);
  assert.equal(change,Math.round(100*(longer.target.glideRatio/base.target.glideRatio-1)) || 0);
  assert.match(text,change>0?/^\+\d+% 遠くへ$/:change<0?/^−\d+% 手前$/:/変更前並み/);
});

test('変更前と同じ設計は差を出さず、1%未満の差は丸めて並みと表示する',()=>{
  const base=solve({});
  assert.equal(glideComparison(base.forecast,base.forecast).text,'滑空は変更前並み');
  assert.equal(glideComparison({ratio:20.08},{ratio:20}).level,'even');
  assert.equal(glideComparison({ratio:19.92},{ratio:20}).text,'滑空は変更前並み');
  assert.deepEqual(glideComparison({ratio:21},{ratio:20}),{level:'gain',change:5,text:'+5% 遠くへ'});
  assert.deepEqual(glideComparison({ratio:18},{ratio:20}),{level:'loss',change:-10,text:'−10% 手前'});
});

test('失速域・調整範囲外・発散する姿勢・後ろすぎる重心では滑空比も軌跡も出さない',()=>{
  const steady={margin:8,aftCgPercent:30,npPercent:40};
  const trimmed={incidence:0,glideRatio:22,stable:true};
  const cases=[
    [{reason:'lift'},steady,'lift'],
    [{reason:'range'},steady,'range'],
    [{reason:'stability'},steady,'stability'],
    [{...trimmed,stable:false},steady,'stability'],
    [trimmed,{margin:-1,aftCgPercent:30,npPercent:40},'stability'],
    [trimmed,{margin:3,aftCgPercent:41,npPercent:40},'stability'],
    [undefined,steady,'lift'],
  ];
  for (const [target,loads,reason] of cases) {
    const forecast=glideForecast(target,loads);
    assert.deepEqual(forecast,{reason});
    const result=glideComparison(forecast,{ratio:20});
    assert.equal(result.level,'warn');
    assert.match(result.text,/予想なし/);
    assert.doesNotMatch(result.text,/\d/);
    assert.equal(glideEnds(forecast,{ratio:20}).now,null);
  }
  assert.deepEqual(glideForecast(trimmed,steady),{ratio:22});
});

test('変更前の着水点は固定され、現在の軌跡だけが滑空比に比例して伸び縮みする',()=>{
  const base={ratio:20};
  const same=glideEnds(base,base), far=glideEnds({ratio:22},base), near=glideEnds({ratio:15},base);
  assert.equal(same.base,far.base);
  assert.equal(same.base,near.base);
  assert.equal(same.now,same.base);
  assert.ok(Math.abs((far.now-9)/(same.base-9)-1.1)<1e-12);
  assert.ok(Math.abs((near.now-9)/(same.base-9)-.75)<1e-12);
  assert.equal(glideEnds({ratio:200},base).now,61);
  const alone=glideEnds({ratio:18},{reason:'lift'});
  assert.equal(alone.base,null);
  assert.equal(alone.now,47);
  assert.equal(glideComparison({ratio:18.4},{reason:'lift'}).text,'1 m降下で約18 m');
});
