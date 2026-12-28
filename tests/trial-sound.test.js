import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupMenuSound} from '../src/presentation/menu-sound.js';
import {createPedalSound} from '../src/presentation/pedal-sound.js';
import {sprintBudget, trialPace} from '../src/domain/ren-practice.js';
import {coachVoice,spinUp} from '../src/presentation/coach-voice.js';

test('ボートマンの声は舵の指示にだけ左右をつけ、水平・離して・低空は優先する',()=>{
  const speak=coachVoice();
  const call=(cue,t,extra={})=>speak({cue,title:'案内',...extra},t)?.[0];
  assert.equal(spinUp[0],0);
  assert.equal(call('prepare',0,{pan:-.6,title:'ポールを左に見て！'}),undefined);
  assert.equal(call('turn',1,{direction:1,aim:8}),1.5);
  assert.equal(call('prepare',2,{direction:1,aim:8}),undefined);
  assert.equal(call('release',2.1),4.5);
  assert.equal(call('return',2.3),undefined);
  assert.equal(call('prepare',4,{direction:-1,aim:-4}),3);
  assert.equal(call('level',4.5,{direction:1,aim:0}),6);
  assert.equal(call('level',7,{title:'そのまま青旗へ！'}),undefined);
  assert.equal(call('attack',8),10.5);
  assert.equal(call('prepare',8.1,{voice:'raise'}),9);
  assert.equal(call('land',9),12);
});

function createBuffer(channels, count, sampleRate) {
  const data = new Float32Array(count);
  return {sampleRate, getChannelData:()=>data};
}

function rms(buffer, start, end) {
  const data = buffer.getChannelData(0).subarray(start*buffer.sampleRate, end*buffer.sampleRate);
  return Math.sqrt(data.reduce((sum,x)=>sum+x*x,0)/data.length);
}

test('旋回は長音、折り返しは短音2回。青旗では祝わず、着水で確定した完走だけに歓声を重ねる', async t=>{
  const played=[], elements=new Map();
  function element(id){
    if(!elements.has(id))elements.set(id,Object.assign(new EventTarget(),{
      dataset:{},getAttribute:()=>null,matches:()=>false,
    }));
    return elements.get(id);
  }
  class AudioContext {
    currentTime=0;
    sampleRate=24000;
    state='running';
    createBuffer=createBuffer;
    createGain(){return {gain:{cancelScheduledValues(){},setTargetAtTime(){}},connect(){}};}
    createBufferSource(){return {
      playbackRate:{},connect(){},
      start(when){this.when=when;played.push(this);},
      stop(){this.stopped=true;},
    };}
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
  await new Promise(resolve=>setImmediate(resolve));
  // The browser may not deliver the stage observer until after a slow render.
  document.body.dataset.stage='countdown';
  document.dispatchEvent(new CustomEvent('wing-call',{detail:'ペラ回します！'}));
  const spin=played.at(-1);
  assert.equal(spin.buffer,'coach');
  document.dispatchEvent(new Event('visibilitychange'));
  assert.ok(!spin.stopped);
  document.body.dataset.stage='flight';
  document.dispatchEvent(new Event('visibilitychange'));
  assert.ok(spin.stopped);
  const signal=async(cue,stage='flight')=>{
    played.length=0;
    document.dispatchEvent(new CustomEvent('trial-cue',{detail:{cue}}));
    document.body.dataset.stage=stage;
    await new Promise(resolve=>setImmediate(resolve));
    return played.map(({buffer})=>typeof buffer==='string'?buffer:'horn');
  };
  assert.deepEqual(await signal('ready'),['count']);
  assert.deepEqual(await signal('start'),['go','wind-pass']);
  assert.deepEqual(await signal('sprint'),['swish','wind-pass']);
  assert.deepEqual(await signal('turn'),['horn','wind-pass']);
  const entry=played[0].buffer;
  assert.ok(rms(entry,.21,.28)>.2);
  assert.deepEqual(await signal('return'),['horn','wind-pass','cheer']);
  const reply=played[0].buffer;
  assert.ok(rms(reply,.04,.1)>.2 && rms(reply,.34,.41)>.2);
  assert.ok(rms(reply,.21,.28)<.1);
  assert.deepEqual(await signal('land'),['wind-pass']);
  assert.deepEqual(await signal('miss','landing'),['near-miss']);
  document.body.dataset.stage='flight';
  element('record-board').dataset.outcome='miss';
  assert.deepEqual(await signal('finish','result'),[]);
  document.body.dataset.stage='flight';
  element('record-board').dataset.outcome='trial';
  assert.deepEqual(await signal('finish','result'),['horn','cheer']);
  assert.ok(rms(played[0].buffer,.53,.65)>.2);
  assert.ok(played[0].when>=.25 && played[1].when-played[0].when>=.3);
  document.body.dataset.stage='replay';
  document.dispatchEvent(new Event('visibilitychange'));
  assert.ok(played.every(source=>source.stopped));
  document.body.dataset.stage='flight';
  element('menu-effects').checked=false;
  assert.deepEqual(await signal('turn'),[]);
});

function driveRig() {
  const sources=[];
  const knob=()=>({setTargetAtTime(value){this.value=value;}});
  const context={
    sampleRate:24000,currentTime:0,createBuffer,
    createBufferSource(){
      const source={playbackRate:knob(),connect(node){this.gain=node.gain;return node;},start(){}};
      sources.push(source);
      return source;
    },
    createGain:()=>({gain:knob(),connect(){}}),
  };
  const pedal=createPedalSound(context,{});
  const [wash,rollers,breath,tips,tension]=sources;
  return {pedal,prop:[wash,tips],chain:[rollers,tension],breath};
}

// Compare the actual loop samples at equal RPM. First differences give
// more weight to the short, high-frequency contacts than to the wash.
function spectrum(voices) {
  const [a,b]=voices.map(v=>v.buffer.getChannelData(0));
  const [low,high]=voices.map(v=>v.gain.value);
  let energy=0, edges=0, previous=0;
  for(let i=0;i<a.length;i++){
    const x=a[i]*low+b[i]*high;
    energy+=x*x;
    edges+=(x-previous)**2;
    previous=x;
  }
  return {level:Math.sqrt(energy/a.length),brightness:Math.sqrt(edges/energy)};
}

test('同じ回転数の巡航でも名大TTは聯より鋭く、両機とも加速で音量を保って風切りと接触音が鋭くなる',()=>{
  const {pedal,prop,chain}=driveRig();
  for(const voices of [prop,chain]) {
    const at=(id,pace)=>{
      pedal(144,trialPace(id)[pace],0,72,sprintBudget,id);
      return spectrum(voices);
    };
    const ren=at('ren','cruise'), nagoya=at('nagoya','cruise');
    assert.ok(nagoya.brightness>ren.brightness*1.25);
    for(const [id,cruise] of [['nagoya',nagoya],['ren',ren]]) {
      const sprint=at(id,'sprint');
      assert.ok(sprint.brightness>cruise.brightness*1.12);
      assert.ok(Math.abs(sprint.level/cruise.level-1)<.05);
      assert.ok(at(id,'rest').level<cruise.level);
    }
  }
});

test('クランクとプロペラは独立して回り、スタミナ切れではペダルが止まる前にチェーンが静まる',()=>{
  const {pedal,prop,chain,breath}=driveRig();
  pedal(180,trialPace('nagoya').sprint,0,90,150,'nagoya');
  assert.ok(chain.every(v=>v.gain.value>0 && v.gain.value<.21));
  assert.ok(breath.gain.value>0 && breath.gain.value<.1);
  pedal(150,0,0,30,0,'nagoya');
  assert.ok(chain.every(v=>v.gain.value===0 && v.playbackRate.value===.5));
  assert.ok(prop.every(v=>v.playbackRate.value===1.25));
  assert.ok(spectrum(prop).level>0);
  pedal(0,0,0,0,0);
  assert.ok([...chain,...prop,breath].every(v=>v.gain.value===0));
});
