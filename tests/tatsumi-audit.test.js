import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measurement, torqueAt } from '../analysis/tatsumi-audit.js';
import { runImu, runModel } from '../analysis/tatsumi-run.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { aircraftDynamics, releaseState } from '../src/domain/aircraft-dynamics.js';
import { launchProfile } from '../src/domain/launch.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

const near=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<tol,x+' vs '+y);

test('バンク・横滑り・ピッチ回転がある模擬飛行で全機法線力から迎角とモーメントを復元',()=>{
  for(const custom of [false,true]) {
    const profile=aircraftProfile(custom?'custom':'ryukai');
    const launch=launchProfile();
    const flow=aircraftDynamics(profile.trainer??profile.design,launch,{weather:'calm',freezePilot:true});
    const s={...releaseState(launch,true,false,profile),u:10.86,v:1.6,w:-1.7,pitch:-.15,bank:.09,height:8.52,
      bodyShift:.1,p:.025,q:.16,r:-.04,leftTip:.753,rightTip:.753};
    const loads=flow.loadsAt(s,0),{air}=loads;
    const rate=flow.rates(s,0,0,0,loads);
    const force=flow.longitudinal(s,0,loads);
    const obs={...s,qdot:rate.q,axial:air.axialSpeed,beta:Math.atan2(Math.tan(air.beta*rad)*air.speed,air.axialSpeed),
      normal:force.upwardNormal/profile.mass};
    const result=torqueAt(obs,{custom});
    near(result.alpha,air.alpha/rad);
    near(result.deficit,0);
    near(result.cg+result.staticMoment+result.rateMoment,force.moment);
    assert.ok(torqueAt({...obs,normal:35},{custom})===null);
  }
});

test('二つの取付位置の角加速度・向心加速度・ピトー回転補正が同じ重心比力と速度を返す',()=>{
  const q=.13,qdot=.22,N=11;
  const rows=[-.4,-.25,-.06,.08,.21,.41].map(time=>{
    const pitch=(q*time+qdot*time*time/2)/rad;
    return {time,main:pitch,air:pitch,az:N+.42*qdot+.30*q*q,airAz:N+.13*qdot-.569*q*q,
      speed:10-.571*q,roll:0,heading:0,aos:0,vane:0,height:8};
  });
  for(const air of [false,true]) {
    const m=measurement(rows,0,{air});
    near(m.qdot,qdot);
    near(m.q,q);
    near(m.normal,N);
    near(m.axial,10);
  }
});

test('助走時は両IMUの符号と静止時の偏りを補正し、対気速度を対地速度として積分しない',()=>{
  const rows=Array.from({length:70},(_,i)=>{
    const time=i*.05,a=time>=1?3:0;
    return {time,main:0,air:0,ay:a+.3,airAy:-a+.2,az:9.8,airAz:9.8,pitot:7};
  });
  for(const air of [false,true]) {
    const result=runImu(rows,{start:1,end:3,air});
    near(result.v,6);
    near(result.x,6);
    near(result.pitot,14);
  }
});

test('同じ台端ピトー指示でも向かい風と推進力で対地速度と仕事が変わる',()=>{
  const a=runModel(1);
  let lo=.25,hi=1;
  for(let i=0;i<10;i++) {
    const mid=(lo+hi)/2;
    if(runModel(mid,'head').pitot<a.pitot) lo=mid;
    else hi=mid;
  }
  const b=runModel(hi,'head');
  assert.ok(Math.abs(a.pitot-b.pitot)<.05);
  assert.ok(a.ground-b.ground>1 && a.contact>b.contact+700);
  for(const m of [a,b]) {
    near(m.u(-m.seconds),0);
    near(m.u(0),m.ground);
    assert.ok(m.aero<0 && m.gravity>0);
  }
});
