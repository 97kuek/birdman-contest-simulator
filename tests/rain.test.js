import {test} from 'node:test';
import assert from 'node:assert/strict';
import {drizzleMix} from '../src/presentation/flight-sound.js';
import {skyAt} from '../src/application/forecast.js';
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

test('小雨はカメラ地点の水平風と上昇気流で流れる。再生時は飛行の風時刻を使う',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera();
  const draw=createDrizzle(scene,true);
  const {drift,gust}=scene.children[0].material.uniforms;
  const yaw=65*Math.PI/180, c=Math.cos(yaw), s=Math.sin(yaw);
  for(const height of [1.5,10]){
    camera.position.set(18*c-132*s,height,-18*s-132*c);
    draw(camera,96,WEATHER['rain-hard'],yaw,12,4);
    const w=windAt('rain-hard',{right:18,forward:132,gustOffset:4,height},12);
    const local=drift.value.clone().add(gust.value);
    assert.ok(Math.abs(local.x-(w.headwind*s-w.crosswind*c))<1e-9);
    assert.ok(Math.abs(local.z-(w.headwind*c+w.crosswind*s))<1e-9);
    assert.ok(Math.abs(local.y-w.updraft)<1e-9);
  }
});

test('湖の一日は10分で巡り、同じ時刻なら同じ天候',()=>{
  for(const [t,sky] of [[0,'dawn'],[89999,'dawn'],[90000,'day'],[300000,'rain'],[360000,'sunset'],[470000,'night'],[600000,'dawn']]) {
    assert.equal(skyAt(t),sky);
    assert.equal(skyAt(t+600000),sky);
    for(const level of ['easy','normal','hard']) assert.ok(WEATHER[sky+'-'+level]);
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
