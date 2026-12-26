import {test} from 'node:test';
import assert from 'node:assert/strict';
import {drizzleMix} from '../src/presentation/flight-sound.js';
import {drawSky} from '../src/application/forecast.js';
import {canopyFrame,createCanopyRain,panelBounds} from '../src/rendering/canopy-rain.js';
import {Mesh,PlaneGeometry,Scene,PerspectiveCamera,Texture,Vector2,Vector4} from 'three';
import {scenarioClimate,flightDensity,moistAirDensity} from '../src/domain/atmosphere.js';
import {WEATHER,windAt} from '../src/domain/weather.js';
import {createDrizzle} from '../src/rendering/drizzle.js';

test('小雨の3条件は種ごとに風を再現し、気温・湿度を飛行密度に反映する',()=>{
  for(const level of ['easy','normal','hard']){
    const key='rain-'+level;
    const climate=scenarioClimate(key,3);
    assert.equal(WEATHER[key].rain,true);
    assert.ok(climate.humidity>.85 && climate.humidity<1);
    assert.equal(flightDensity(key,3,1),moistAirDensity(climate));
    assert.notEqual(flightDensity(key,3,1),flightDensity('day-'+level,3,1));
    const p={right:2,forward:104,height:4,gustOffset:8};
    assert.deepEqual(windAt(key,p,4),windAt(key,p,4));
    assert.notDeepEqual(windAt(key,p,4),windAt('day-'+level,p,4));
  }
});

test('小雨の粒子はカメラ切替で伸び続けず、動きを減らす設定と晴天で消える',()=>{
  const scene=new Scene(), camera=new PerspectiveCamera();
  const draw=createDrizzle(scene,true),drops=scene.children[0];
  const wet=WEATHER['rain-easy'];
  draw(camera,12,wet,0);
  assert.ok(drops.visible);
  camera.position.set(10,0,4);
  draw(camera,12.02,wet,0);
  assert.ok(drops.material.uniforms.observer.value.length()<14.001);
  draw(camera,0,wet,0);
  assert.equal(drops.visible,false);
  draw(camera,12.04,WEATHER['day-easy'],0);
  assert.equal(drops.visible,false);
});

test('組立場で毎回異なる空を引き、どの難易度でも同じ空で飛べる',()=>{
  for (const previous of [undefined,'day','rain','night','dawn','sunset']) {
    const skies = new Set([0,.25,.5,.75,.999].map(n=>drawSky(previous,()=>n)));
    assert.equal(skies.size,previous ? 4 : 5);
    assert.ok(!skies.has(previous));
    for (const sky of skies) for (const level of ['easy','normal','hard']) assert.ok(WEATHER[sky+'-'+level]);
  }
});

test('カウルの水滴は小雨の操縦席だけ。速度と横滑りで流れが変わる',()=>{
  const wet=WEATHER['rain-easy'],face={};
  const frame=(sample={},view='pilot',cut=null,time=4,weather=wet)=>
    canopyFrame(weather,view,cut,time,sample,face);
  assert.equal(frame().rush,0);
  const fast=frame({speed:14,sideslipDeg:10});
  assert.equal(fast.rush,1);
  assert.ok(fast.side<0);
  assert.equal(frame({speed:14,sideslipDeg:-10}).side,-fast.side);
  assert.equal(frame({},'boat'),null);
  assert.equal(frame({},'pilot',()=>{}),null);
  assert.equal(frame({},'pilot',null,0),null);
  assert.equal(frame({},'pilot',null,4,WEATHER['day-easy']),null);
});

test('機体ごとに液晶の位置と大きさを画面座標に変換して水滴から保護する',()=>{
  const camera=new PerspectiveCamera(90,1,.01,100);
  const face=new Mesh(new PlaneGeometry(.2,.1));
  face.position.set(.2,-.3,-1);
  face.updateMatrixWorld();
  const measured=()=>panelBounds(face,camera,new Vector4()).toArray().map(n=>+n.toFixed(4));
  assert.deepEqual(measured(),[.6,.35,.05,.025]);
  camera.zoom=2;
  camera.updateProjectionMatrix();
  assert.deepEqual(measured(),[.7,.2,.1,.05]);
});

test('小雨の屈折は描画済みの色を再利用し、通常描画の一時テクスチャは不要になったら解放する',()=>{
  let draws=0,disposals=0,colour;
  const copies=[];
  const renderer={
    autoClear:true,
    copyFramebufferToTexture(texture){
      if(!copies.includes(texture))texture.addEventListener('dispose',()=>disposals++);
      copies.push(texture);
    },
    render(drops){
      draws++;
      assert.equal(this.autoClear,false);
      colour=drops.material.uniforms.sceneColour.value;
    },
  };
  const draw=createCanopyRain(renderer),size=new Vector2(390,844);
  const camera=new PerspectiveCamera(),face=new Mesh(new PlaneGeometry());
  face.position.z=-1;
  face.updateMatrixWorld();
  const frame=canopyFrame(WEATHER['rain-normal'],'pilot',null,1,{},face);
  draw(frame,camera,size);
  draw(frame,camera,size);
  assert.equal(colour,copies[0]);
  assert.equal(copies[0],copies[1]);
  draw(frame,camera,size.set(600,800));
  assert.equal(disposals,1);
  draw(null,camera,size);
  assert.equal(disposals,2);
  const hdr=new Texture();
  draw(frame,camera,size,hdr,new Texture());
  assert.equal(colour,hdr);
  assert.equal(copies.length,3);
  assert.equal(draws,4);
  assert.equal(renderer.autoClear,true);
});

test('朝夕の風は再挑戦で同じ。気温と湿度を密度に反映する',()=>{
  for(const period of ['dawn','sunset'])for(const level of ['easy','normal','hard']){
    const key=period+'-'+level, p={forward:113,right:2,height:6,gustOffset:4};
    assert.equal(WEATHER[key].period,period);
    assert.equal(flightDensity(key,3,1),moistAirDensity(scenarioClimate(key,3)));
    assert.notEqual(flightDensity(key,3,1),flightDensity('day-'+level,3,1));
    assert.deepEqual(windAt(key,p,4),windAt(key,p,4));
    assert.notDeepEqual(windAt(key,p,4),windAt('day-'+level,p,4));
  }
});

test('小雨は風速が上がっても控えめに鳴り、着水後は高域を抑える',()=>{
  for(const speed of [0,8,14,25]) for(const cockpit of [true,false]) {
    for(let t=0;t<60;t+=.25){
      const {level,cutoff}=drizzleMix(speed,cockpit,false,t);
      assert.ok(level>=.055 && level<=.12 && cutoff<=3400);
    }
    assert.deepEqual(drizzleMix(speed,cockpit,true,0),{level:.055,cutoff:1600});
  }
});
