import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { sceneAssetUrl } from '../src/rendering/asset-url.js';
import { renderBudget, adaptiveQuality, gpuClock } from '../src/rendering/render-budget.js';
import { parkedPasses, deckPasses } from '../src/rendering/phone-profile.js';

test('スマホのプリロードとGLBからの画像参照は同じ軽量版を指し、PCと未変換の素材は元のまま', t => {
  const base = 'https://example.org/birdman/';
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { baseURI: base + 'index.html' } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  });
  const versions = { 'terrain/shore.webp': 'a', 'terrain/shore.mobile.webp': 'b', 'terrain/grain.webp': 'c' };
  const relative = 'models/../terrain/shore.webp';
  const small = base + 'terrain/shore.mobile.webp?v=b';
  assert.equal(sceneAssetUrl(relative, true, versions), small);
  assert.equal(sceneAssetUrl(base + 'terrain/shore.webp', true, versions), small);
  assert.equal(sceneAssetUrl(small, true, versions), small);
  assert.equal(sceneAssetUrl(relative, false, versions), base + 'terrain/shore.webp?v=a');
  assert.equal(sceneAssetUrl('terrain/grain.webp', true, versions), base + 'terrain/grain.webp?v=c');
  assert.equal(sceneAssetUrl('https://example.org/terrain/shore.webp', true, versions), 'https://example.org/terrain/shore.webp');
  assert.equal(sceneAssetUrl('blob:example', true, versions), 'blob:example');
});

const caps = {maxTextureSize:16384, maxSamples:4};

test('端末種別だけでなくGPU・メモリ・CPUの制約で初期画質を決める', () => {
  const pc=renderBudget(caps,false);
  const phone=renderBudget(caps,true);
  assert.ok(!pc.compact && phone.compact && pc.shadow>phone.shadow);
  for (const limited of [
    renderBudget({...caps,maxTextureSize:4096},false),
    renderBudget({...caps,maxSamples:1},false),
    renderBudget(caps,true,{deviceMemory:2}),
    renderBudget(caps,false,{hardwareConcurrency:2}),
  ]) {
    assert.ok(limited.compact && limited.pixels<phone.pixels && limited.reflection<phone.reflection);
  }
  assert.ok(adaptiveQuality(pc,2)(0,3840,2160).ratio**2*3840*2160 <= pc.pixels+1);
  assert.equal(adaptiveQuality(phone,.9)(0,390,844).ratio,.9);
});

test('反射・遠景から負荷を下げ、解像度は安定後に段階復帰する', () => {
  const adjust=adaptiveQuality(renderBudget(caps,true),3);
  function frames(n,ms) {
    let quality;
    for(let i=0;i<n;i++) quality=adjust(ms,390,844);
    return quality;
  }
  const high=frames(1,0);
  assert.ok(high.ratio>2 && high.ratio**2*390*844<=1900001);
  assert.deepEqual(frames(11,50),high);
  assert.deepEqual(frames(1,1000),high);
  const medium=frames(12,50);
  assert.equal(medium.ratio,high.ratio);
  assert.ok(medium.lodScale<high.lodScale && medium.mirrorInterval===32);
  assert.equal(frames(12,50).ratio,high.ratio-.2);
  assert.deepEqual(frames(150,16),medium);
  assert.deepEqual(frames(150,16),high);
  assert.equal(frames(100,60).ratio,1.5);
});

test('GPU計測のないフレームを軽負荷と誤認しない', () => {
  const adjust=adaptiveQuality(renderBudget(caps,false),2);
  for(let i=1;i<=24;i++) {
    const quality=adjust(16,1400,800,i%8===0?28:undefined);
    assert.equal(quality.mirrorInterval,i<24?0:32);
  }
});

test('GPU時間は非同期で回収し、無効な測定値と非対応環境を除外する', () => {
  let ready=false, disjoint=true, begins=0, ends=0, reads=0;
  const clock=gpuClock({
    getExtension:()=>({TIME_ELAPSED_EXT:1,GPU_DISJOINT_EXT:2}),createQuery:()=>({}),
    beginQuery:()=>begins++,endQuery:()=>ends++,getParameter:()=>disjoint,
    QUERY_RESULT_AVAILABLE:3, QUERY_RESULT:4,
    getQueryParameter:(_,id)=>id===3?ready:(reads++,27500000),
  });
  const draw=timer=>{for(let i=0;i<16;i++){timer.begin();timer.end();}};
  draw(clock);
  assert.equal(clock.read(),undefined);
  assert.deepEqual([begins,ends,reads],[1,1,0]);
  ready=true;
  assert.equal(clock.read(),undefined);
  assert.equal(reads,0);
  disjoint=false;
  draw(clock);
  assert.equal(clock.read(),27.5);
  assert.equal(clock.read(),undefined);
  draw(gpuClock({getExtension:()=>null}));
});

test('スマホの着水後のカットで背景の再描画を間引き、カット終了で必ず再同期する',()=>{
  const frame = deckPasses();
  assert.deepEqual(frame(0,true), {shadows:true,mirror:true});
  assert.deepEqual(frame(17,true), {shadows:false,mirror:false});
  assert.deepEqual(frame(50,true), {shadows:true,mirror:false});
  assert.deepEqual(frame(100,true), {shadows:true,mirror:false});
  assert.deepEqual(frame(116,true), {shadows:false,mirror:true});
  assert.equal(frame(133,false),null);
  assert.deepEqual(frame(150,true), {shadows:true,mirror:true});
});

test('準備中のみ影と反射を共有し、視点・光源・機体・湖岸が変わればすぐ再描画する', () => {
  const camera = new PerspectiveCamera();
  const update = parkedPasses(camera);
  const model = {}, shore = {}, other = {};
  assert.ok(update(0, model, 'day'));
  assert.ok(!update(33, model, 'day'));
  assert.ok(update(66, model, 'day', shore));
  assert.ok(update(99, model, 'night', shore));
  assert.ok(update(132, other, 'night', shore));
  camera.position.x++;
  assert.ok(update(165, other, 'night', shore));
  camera.rotation.y += .2;
  assert.ok(update(198, other, 'night', shore));
  camera.zoom = 2;
  camera.updateProjectionMatrix();
  assert.ok(update(231, other, 'night', shore));
  assert.ok(!update(331, other, 'night', shore));
  assert.ok(update(365, other, 'night', shore));
  assert.ok(update(398, null, 'night', shore));
  assert.ok(update(431, null, 'night', shore));
  assert.ok(update(464, other, 'night', shore));
});

test('フレーム時間は場面ごとに集計し、バックグラウンド時間は含めない',async()=>{
  const {frameMonitor}=await import('../src/rendering/phone-profile.js');
  const rows=[],tick=frameMonitor(row=>rows.push(row));
  for(let i=0;i<=120;i++) tick('flight',20*i);
  tick(null,10000);
  for(let i=0;i<6;i++)tick('landing',10100+i*60);
  tick('result',10500);
  assert.deepEqual(rows,[{stage:'flight',frames:120,fps:50,p95ms:20,over50ms:0},
    {stage:'landing',frames:5,fps:17,p95ms:60,over50ms:5}]);
});
