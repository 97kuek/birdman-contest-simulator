import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitShift, knots, replayModel, stickSequence } from '../analysis/tatsumi-inverse.js';
import { localPitch, localBalance } from '../analysis/tatsumi-moment.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { aircraftDynamics, releaseState } from '../src/domain/aircraft-dynamics.js';
import { launchProfile } from '../src/domain/flight.js';

test('時刻が不等間隔でも局所二次式の角度と一次・二次微分を復元する',()=>{
  const rows=[-.38,-.19,-.14,.04,.12,.25,.39].map(t=>({time:t+7,main:-4+3*t+8*t*t}));
  const {pitch,q,qdot}=localPitch(rows,7,'main');
  for(const [v,target] of [[pitch,-4],[q,3],[qdot,16]]) assert.ok(Math.abs(v/rad-target)<1e-8);
});

test('模擬計器と既知の体重移動から局所モーメントの符号・腕・単位を検算する',()=>{
  const profile=aircraftProfile(),launch=launchProfile();
  const flow=aircraftDynamics(profile.design,launch,{weather:'calm'});
  for(const bodyShift of [-.07,.04]) {
    const s={...releaseState(launch,true,false),pitch:0,q:0,u:10.5,w:0,bodyShift};
    const {moment,upwardNormal}=flow.longitudinal(s,0,flow.loadsAt(s,0));
    const qdot=moment/profile.pitchInertia;
    const rows=[-.3,-.1,0,.1,.3].map(time=>({time,main:.5*qdot*time*time/rad,
      az:upwardNormal/profile.mass+.42*qdot,height:s.height-.45,speed:s.u}));
    assert.ok(Math.abs(localBalance(rows,0).shift-bodyShift*1000)<1e-5);
  }
});

test('既知の身体変位をピッチだけから復元し、手動入力の制限を守る',()=>{
  const m=replayModel();
  const x=knots.map(t=>m.initial.bodyShift*Math.exp(-t/.45)+.074*Math.sin(1.6*t)*Math.exp(-t/7));
  const sample=a=>a.filter((v,i)=>i%5===0);
  const target=sample(m.replay(x,120,false));
  const y=fitShift(m,sample,target);
  assert.ok(Math.max(...x.map((v,i)=>Math.abs(y[i]-v)))<.003);
  for(const trainer of [true,false]) {
    const inputs=stickSequence(y,trainer);
    assert.equal(inputs.length,160);
    for(const s of inputs) assert.ok(Math.abs(s.command)<=1 && Math.abs(s.bodyShift)<=.1);
  }
});
