import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { soundBank, soundFiles, themeTrack } from '../src/presentation/sound-assets.js';

test('配信する音源は重複せずすべて存在する', () => {
  assert.equal(new Set(soundFiles).size, soundFiles.length);
  for (const name of soundFiles) {
    assert.ok(existsSync(new URL('../assets/sound/'+name+'.mp3',import.meta.url)),name);
  }
});

test('同じ効果音の同時読み込みは一度にまとめ、失敗したら再試行できる', async () => {
  const ready = [];
  let requests = 0;
  const load = soundBank({decodeAudioData: async bytes => bytes},
    (name,buffer) => ready.push([name,buffer]),
    async url => ({ok: ++requests > 1, arrayBuffer: async () => url}));
  assert.equal(await load('rain'), undefined);
  const retry = load('rain');
  assert.equal(load('rain'), retry);
  await retry;
  assert.equal(load('rain'), retry);
  assert.equal(requests, 2);
  assert.deepEqual(ready, [['rain','./sound/rain.mp3']]);
});

import {sceneMusic,sceneTrack} from '../src/presentation/scene-music.js';

test('発進までは同じ曲。設計、記録、リプレイは別々の曲を必要なときだけ読み込む',async()=>{
  assert.equal(sceneTrack('setup',false),sceneTrack('countdown'));
  const modes=[sceneTrack('setup',false),sceneTrack('setup',true),sceneTrack('result'),sceneTrack('replay')];
  assert.equal(new Set(modes).size,4);
  const pending=[],played=[];
  const ctx={currentTime:1,decodeAudioData:x=>x,
    createBufferSource:()=>({connect(){},start(){played.push(this.buffer);},stop(){}}),
    createGain:()=>({gain:{setTargetAtTime(){}},connect(){}})};
  const swap=sceneMusic(ctx,{},async name=>name,url=>new Promise(resolve=>pending.push(()=>resolve({ok:true,arrayBuffer:()=>url}))));
  await swap(modes[0]);
  await swap(modes[0]);
  const design=swap(modes[1]), replay=swap(modes[3]);
  pending[1]();await replay;
  pending[0]();await design;
  await swap(null);
  assert.deepEqual(played,[modes[0],'./sound/wii-snorkeling.mp3']);
});

test('場面曲を取得できなくても主題曲のループ位置を守り、途中で頭に戻さない',async()=>{
  const played=[];
  const ctx={currentTime:0,
    createBufferSource:()=>({connect(){},start(){played.push([this.buffer,this.loopStart]);},stop(){}}),
    createGain:()=>({gain:{setTargetAtTime(){}},connect(){}})};
  const swap=sceneMusic(ctx,{},async name=>name,async()=>({ok:false,status:404}));
  await swap(sceneTrack('result'));
  await swap(sceneTrack('replay'));
  await swap(themeTrack.name);
  assert.deepEqual(played,[[themeTrack.name,themeTrack.loopStart]]);
});

test('結果からの再設計も組立場と同じ曲に切り替わる',()=>{
  assert.equal(sceneTrack('result',true),sceneTrack('setup',true));
  assert.notEqual(sceneTrack('result',true),sceneTrack('result',false));
});
