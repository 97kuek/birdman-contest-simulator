import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { bodyShiftFromCg, cgShiftFromBody, pilotInertia } from '../src/domain/pilot-shift.js';
import { pilotMoments, pronePose } from '../src/domain/trainer-pilot.js';
import { trainerLaunch } from '../src/domain/trainer-launch.js';
import { createFlight, launchProfile } from '../src/domain/flight.js';
import { rampSample } from '../src/application/flight-session.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const length=([x,y],[u,v])=>Math.hypot(x-u,y-v);
const neutral=pronePose(0), p=aircraftProfile('custom');

test('グリップと腹の高さを保ち、肘・膝を曲げても各節の長さは一定',()=>{
  const bones=pose=>[
    length([0,0],pose.elbow),length(pose.elbow,pose.shoulder),
    length(pose.shoulder,pose.hip),length(pose.hip,pose.knee),length(pose.knee,pose.ankle),
  ];
  for(const limit of [0,.025,.05,.1]) for(let i=-100;i<=100;i++) {
    const pose=pronePose(i/1000,limit);
    bones(neutral).forEach((l,j)=>near(l,bones(pose)[j]));
    near(pose.hip[1],neutral.hip[1]);
    assert.ok(Math.abs(pose.slip)<=limit+1e-9 && pose.knee[1]>=-.0450001);
    assert.ok(pose.elbow[1]>=neutral.elbow[1]-1e-9);
  }
  near(pronePose(.1,0).travel,.021635,1e-6);
  near(pronePose(.1,.05).travel,.071635,1e-6);
});

test('全機重心の前後限界、重量比、トリムの逆変換と慣性を直接計算で検算',()=>{
  near(cgShiftFromBody(-.1,p),-.044886,1e-6);
  near(cgShiftFromBody(.1,p),.047933,1e-6);
  for(const pilot of [40,48,85]) {
    const plane=aircraftProfile('custom',{pilot,seat:30});
    let previous=-Infinity;
    for(let i=-200;i<=200;i++) {
      const travel=i/2000, a=pronePose(travel);
      const shift=cgShiftFromBody(travel,plane);
      assert.ok(shift>previous);
      previous=shift;
      near(shift,pilot*(a.x-neutral.x)/plane.mass);
      near(bodyShiftFromCg(shift,plane),travel);
      const station=plane.pilotStation-plane.cg-neutral.x;
      const delta=pilot*(a.xx-neutral.xx+2*station*(a.x-neutral.x))-plane.mass*shift**2;
      near(pilotInertia(plane,travel).pitch,plane.pitchInertia+delta);
    }
    for(const t of [-.13,.15]) near(bodyShiftFromCg(cgShiftFromBody(t,plane),plane),t);
  }
  near(cgShiftFromBody(.1),.048);
});

test('助走から脚の収納まで重心が連続し、無操作なら腰は中央に留まる',()=>{
  const launch=trainerLaunch(p,launchProfile());
  const sample=t=>rampSample(launch,'reference',launch.duration+t,0,p);
  const game=createFlight(p.trainer,modelHull(trainerModel()(p)),{weather:'reference'});
  near(sample(0).shift,p.releaseCgShift,1e-6);
  near(game.current().shift,p.releaseCgShift);
  assert.ok(sample(-.35).shift>0 && sample(-.14).shift<sample(0).shift);
  game.advanceTo(1);
  for(const s of game.samples) {
    near(s.bodyShift,0);
    near(s.shift,pilotMoments(0,s.t).dx*.48);
    if(s.t>=.18) near(s.shift,0);
  }
});

test('自作機の3Dで手は固定、腰と足は異なる量だけ移動し、リプレイで姿勢が戻る',()=>{
  const m=trainerModel()(p);
  function pose(t,shift) {
    m.getObjectByName('pilot').userData.setBodyOffset(shift);
    m.userData.poseMechanisms({t,groundSpeed:8});
    return ['grip-center','pilot-hip','ankle'].map(name=>m.getObjectByName(name).getWorldPosition(new Vector3()).z);
  }
  const base=pose(2,0), aft=pose(2,.1);
  near(aft[0],base[0]);
  near(aft[1]-base[1],.1);
  near(aft[2]-base[2],pronePose(.1).slip);
  pose(-.4,0);
  assert.deepEqual(pose(2,0),base);
});
