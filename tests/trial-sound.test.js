import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupMenuSound} from '../src/presentation/menu-sound.js';

test('飛行中の計時音・折り返しの拍手・着水と同時の判定音を鳴らし、消音は尊重する', async t=>{
  const played=[], elements=new Map();
  function element(id){
    if(!elements.has(id))elements.set(id,Object.assign(new EventTarget(),{
      dataset:{},getAttribute:()=>null,matches:()=>false,
    }));
    return elements.get(id);
  }
  class AudioContext {
    currentTime=0;
    state='running';
    createGain(){return {gain:{cancelScheduledValues(){},setTargetAtTime(){}},connect(){}};}
    createBufferSource(){return {playbackRate:{},connect(){},start(){played.push(this.buffer);}};}
    decodeAudioData(url){return url.split('/').at(-1).split('.')[0];}
  }
  const browser={
    document:Object.assign(new EventTarget(),{body:element('body'),getElementById:element}),
    window:{AudioContext},MutationObserver:class {observe(){}},
    fetch:async url=>({ok:true,arrayBuffer:async()=>url}),
    localStorage:{getItem:()=>JSON.stringify({music:false,effects:true})},
  };
  for(const [key,value] of Object.entries(browser)){
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key]);
    Object.defineProperty(globalThis,key,{value,configurable:true});
  }
  document.body.dataset.stage='flight';
  setupMenuSound();
  document.dispatchEvent(new Event('flight-ready'));
  const signal=async(cue,stage='flight')=>{
    played.length=0;
    document.dispatchEvent(new CustomEvent('trial-cue',{detail:{cue}}));
    document.body.dataset.stage=stage;
    await new Promise(resolve=>setImmediate(resolve));
    return [...played];
  };
  assert.deepEqual(await signal('ready'),['count']);
  assert.deepEqual(await signal('start'),['go','wind-pass']);
  assert.deepEqual(await signal('return'),['confirm','wind-pass','cheer']);
  assert.deepEqual(await signal('miss','landing'),['near-miss']);
  document.body.dataset.stage='flight';
  assert.deepEqual(await signal('finish','result'),['go','cheer']);
  element('menu-effects').checked=false;
  assert.deepEqual(await signal('turn'),[]);
});

import { createPedalSound } from '../src/presentation/pedal-sound.js';
test('加速中もチェーン音を抑え、休脚でチェーンだけ止まる',()=>{
  const gains=[];
  const knob=()=>({setTargetAtTime(value){this.value=value;}});
  const context={
    sampleRate:8000,currentTime:0,
    createBuffer:()=>({getChannelData:()=>new Float32Array(16000)}),
    createBufferSource:()=>({playbackRate:knob(),connect:node=>node,start(){}}),
    createGain(){const gain=knob();gains.push(gain);return {gain,connect(){}};},
  };
  const pedal=createPedalSound(context,{});
  const [prop,chain,breath]=gains;
  pedal(180,390,0,90,150);
  assert.ok(chain.value>0 && chain.value<.21 && breath.value<.1);
  pedal(150,0,0,0,0);
  assert.equal(chain.value,0);
  assert.ok(prop.value>0);
});
