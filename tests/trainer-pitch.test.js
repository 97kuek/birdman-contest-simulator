import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { aircraftDynamics } from '../src/domain/aircraft-dynamics.js';
import { boomCompliance } from '../src/domain/tail-boom.js';
import { launchProfile } from '../src/domain/launch.js';
import { pilotInertia, manualBodyRate } from '../src/domain/pilot-shift.js';
import { glideEquilibrium } from '../src/domain/trainer-stability.js';
import { trainerTrim, trainerTailTrim } from '../src/domain/trainer-trim.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';
import { linearize, pulse, response } from '../analysis/trainer-pitch-response.js';

const base=aircraftProfile('custom');
const playable=aircraftDynamics(base.trainer,launchProfile(),{weather:'calm',pilot:true,contestOpening:true});

test('微小なピッチ角速度による尾翼の減衰は局所流速から求めた値と整合する',()=>{
  const full=linearize(base);
  const tail=full.torqueSlope-linearize(base,{gain:0}).torqueSlope;
  const liftSlope=.90*.5*base.airDensity*base.trainer.designSpeed**2*base.tailArea*base.tailLiftSlopePerDegree/rad;
  const boom=boomCompliance(base);
  const spring=1+liftSlope*boom.anglePerNewton*(1-boom.effectiveMass/base.mass);
  const expected=-liftSlope*base.tailArm**2/(base.trainer.designSpeed*spring);
  assert.ok(full.residual<1e-4);
  assert.ok(Math.abs(tail/expected-1)<.01);
});

test('静的トリム近傍に水平速度の微小外乱を入れた時の周期と増減が固有値と一致する',()=>{
  // Independent eigenvalues from analysis/trainer-modes.R, free air, frozen pilot.
  for(const [designSpeed,T,re] of [[8.2,4.268,.0516],[8.3,5.153,-.0232],
    [9.1,8.777,-.0924],[10.5,10.606,-.0691],[12,12.435,-.0543]]) {
    const {incidence,stable}=trainerTailTrim(base,designSpeed);
    assert.equal(stable,re<0);
    const p=aircraftProfile('custom',{designSpeed,tailIncidence:incidence});
    const result=pulse(p,.001);
    assert.ok(Math.abs(result.period-T)<.02);
    assert.ok(Math.abs(result.growth-re)<.001);
  }
});

test('離台後のピッチ履歴は積分刻みを半減しても変わらない',()=>{
  const a=response(base),b=response(base,{hz:240});
  assert.equal(a.length,b.length);
  for(const [i,s] of a.entries()) assert.ok(Math.abs(s.pitch-b[i].pitch)<.001);
});

test('設計機は離台から手動のみで、姿勢・速度・高度・時間に応じた操縦を加えない',()=>{
  const {flow,s}=glideEquilibrium(base,trainerTrim(base));
  // Check the normal playable path with the pilot unlocked below.
  assert.equal(flow.rates(s,0,1,0).bodyShift,0);
  for(const input of [-1,-.2,0,.2,1]) {
    const target=manualBodyRate(0,input);
    assert.equal(Math.sign(target),Math.sign(input));
    for(const t of [0,.6,2.45,4.4,30]) {
      const state={...s,bodyShift:0,height:t?1:10,u:t?8:13,pitch:t?-.2:.2,w:t?-1:1,q:t?-.4:.4};
      const rate=playable.rates(state,t,input,0);
      assert.equal(rate.bodyShift,target);
    }
  }
  const trace=response(base);
  assert.ok(trace.every(s=>s.shift===0));
});

test('前後移動の慣性変化を含む角運動量の時間微分は空力モーメントと一致する',()=>{
  const {s}=glideEquilibrium(base,trainerTrim(base));
  for(const bodyShift of [-.083,0,.06]) for(const command of [-1,1]) {
    const state={...s,bodyShift,q:-.31};
    const rate=playable.rates(state,1,command,0);
    const {moment}=playable.longitudinal(state,1,playable.loadsAt(state,1));
    const inertia=pilotInertia(base,bodyShift);
    const at=dt=>pilotInertia(base,bodyShift+dt*rate.bodyShift).pitch;
    const change=(at(1e-5)-at(-1e-5))/2e-5;
    assert.ok(Math.abs(moment-rate.q*inertia.pitch-change*state.q)<1e-7);
  }
});

test('主翼荷重が変わると尾翼の吹き下ろしは翼間距離と対気速度に応じて遅れる',()=>{
  for (const boom of [2.3,3]) {
    const p=aircraftProfile('custom',{boom});
    const {s,flow}=glideEquilibrium(p,trainerTrim(p));
    const loads=flow.loadsAt(s,0);
    loads.groundFactor=1;
    const changed={...s,downwash:s.downwash+.01};
    const rate=flow.rates(changed,0,0,0,loads);
    const arm=p.tailArm+p.wingMomentArmChords*p.chord;
    assert.ok(Math.abs(rate.downwash+.02*loads.air.axialSpeed/arm)<1e-10);
    const pulse=flow.rates({...s,nearWake:s.nearWake+.01},0,0,0,loads);
    assert.ok(pulse.nearWake<0 && pulse.downwash>0);
    assert.ok(Math.abs(pulse.nearWake+pulse.downwash)<1e-9);
    assert.ok(flow.longitudinal(changed,0,loads).moment>flow.longitudinal(s,0,loads).moment);
    assert.ok(Math.abs(flow.rates(s,0,0,0,loads).downwash)<1e-9);
  }
});
