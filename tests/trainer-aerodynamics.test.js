import { bodyShiftFromCg } from '../src/domain/pilot-shift.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { aircraftDynamics, designLoads, releaseState, trainerStaticProbe } from '../src/domain/aircraft-dynamics.js';
import { trainerPolar } from '../src/domain/trainer-polar.js';
import { GRAVITY, RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';
import { poseAt, simulateFlight } from '../src/domain/flight.js';
import { launchProfile } from '../src/domain/launch.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { FlightSession } from '../src/application/flight-session.js';

const custom = values=>aircraftProfile('custom',values);
const near = (a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps, a+' != '+b);

test('巡航基準点で重量と揚力、縦モーメントが釣り合う。主翼前進と後退で回転が逆になる',()=>{
  const p=custom(), {lift,moment}=trainerStaticProbe(p)(p.cruiseSpeed,0);
  near(lift,p.mass*GRAVITY);
  near(moment,0);
  for (const mount of [-50,50]) {
    const moved=custom({mount});
    const {moment:m}=trainerStaticProbe(moved)(p.cruiseSpeed,0);
    const wingForce=designLoads(p).wing.leftLift*2;
    near(m, moved.cg*lift - mount/1000*wingForce);
    assert.ok(m*mount<0);
  }
});

test('CGがNPを通過すると実際のピッチ角加速度の迎角微分が反転する',()=>{
  const p=custom({seat:30,mount:-80,boom:2.3,tail:2.8,span:28});
  const {margin}=designLoads(p);
  const travel=bodyShiftFromCg(margin/100*p.chord,p);
  assert.ok(travel>0 && travel<.1);
  const launch=launchProfile(), flow=aircraftDynamics(p.trainer,launch,{weather:'calm'});
  const state=releaseState(launch,true,false,p,{pitchRateDeg:0});
  function acceleration(alpha,bodyShift) {
    Object.assign(state,{u:p.cruiseSpeed,w:0,pitch:alpha,bodyShift});
    const loads=flow.loadsAt(state,0);
    loads.groundFactor=1;
    return flow.rates(state,1,0,0,loads).q;
  }
  const slope=x=>(acceleration(.0001,x)-acceleration(-.0001,x))/.0002;
  assert.ok(slope(0)<0);
  near(slope(travel),0,1e-5);
  assert.ok(slope(.1)>0);
});

test('1G失速速度の動圧で主翼最大揚力と尾翼荷重の合計が重量になる',()=>{
  for (const changes of [{},{mount:-80},{pilot:75,tail:3.7,span:22,seat:45}]) {
    const p=custom(changes), {stallSpeed}=designLoads(p);
    const q=.5*p.airDensity*stallSpeed**2;
    const area=p.area*p.trainer.span/p.design.span;
    const main=q*area*p.maxLiftCoefficient;
    const tail=p.mass*GRAVITY-main;
    near(q*area*p.chord*p.wingMomentCoefficient+main*p.wingMomentArmChords*p.chord-tail*p.tailArm,0);
  }
});

test('失速前から抗力が増え、最大揚力を越える迎角では揚力が落ちる',()=>{
  const p=custom(), max=p.maxLiftCoefficient, slope=p.wingLiftSlopePerDegree/rad;
  const polar=angle=>trainerPolar(angle,slope,max);
  const peak=1.2*max/slope;
  near(polar(peak).cl,max);
  assert.ok(polar(peak-2*rad).extraCd>0 && polar(peak-2*rad).extraCd<polar(peak).extraCd);
  assert.ok(polar(peak+4*rad).cl<max && polar(peak+4*rad).extraCd>polar(peak).extraCd);
  near(polar(Math.PI/2).cl,0);
  for (const angle of [.8*max/slope,max/slope,peak,peak+12*rad]) {
    near(polar(angle-1e-9).cl,polar(angle+1e-9).cl);
    near(polar(angle-1e-9).extraCd,polar(angle+1e-9).extraCd);
  }
});

test('同じ速度・姿勢でも片翼の局所流だけで失速し、反対側にも再現できる',()=>{
  const p=custom(), launch=launchProfile();
  const state=releaseState(launch,true,false,p,{pitchDeg:6,pitchRateDeg:0});
  Object.assign(state,{u:10,w:0});
  const load=sign=>aircraftDynamics(p.trainer,launch,{weather:'calm',
    releaseExperiment:{wingWindAt:(_,side)=>({updraft:sign*(side==='left'?1:-1)})}
  }).loadsAt(state,0);
  const base=load(0), left=load(1), right=load(-1);
  assert.ok(base.stallExcess<0 && left.stallExcess>0);
  assert.ok(left.structure.leftSection.excess>0 && left.structure.rightSection.excess<0);
  assert.ok(left.profileDrag>base.profileDrag);
  near(left.profileDrag,right.profileDrag);
  near(left.gustRoll,-right.gustRoll);
});

test('無風・無操縦で重心の力学的エネルギーが増えず、過度の主翼前進で失速域に入る',()=>{
  const build=trainerModel(), energy=s=>GRAVITY*s.height+.5*s.speed**2;
  let previous=-Infinity;
  for(const [mount,seat] of [[80,0],[50,0],[0,0],[-40,0],[-50,0],[-60,0],[-70,0],[-80,0],[-80,20]]) {
    const p=custom({mount,seat}), hull=modelHull(build(p));
    const run=simulateFlight(p.trainer,hull,{weather:'calm',waves:false});
    const samples=run.samples;
    for(let i=1;i<samples.length;i++) assert.ok(energy(samples[i])<=energy(samples[i-1])+1e-8);
    const peak=Math.max(...samples.map(s=>s.stallExcess));
    assert.ok(peak>previous);
    // Distinguish the low-speed departure excursion from deep stall
    // on the subsequent pull-up. Both disappear with sufficient aft mount.
    assert.equal(peak>0,mount<=50);
    if(mount===0 || mount===50) {
      assert.ok(peak<.03);
      assert.ok(samples.filter(s=>s.t>=1).every(s=>s.stallExcess<0));
    }
    if(mount<=-60) assert.ok(peak>.15);
    previous=peak;
    assert.ok(Number.isFinite(poseAt(run,1.137).stallExcess));
  }
});

test('同じ昼の風で主翼前進と搭乗位置後退が重なると失速し、記録に時刻が残る',()=>{
  const build=trainerModel();
  function fly(mount,seat=0) {
    const p=custom({mount,seat});
    const session=new FlightSession(modelHull(build(p)),'day-easy',()=>0,undefined,'custom',undefined,{design:p.trainer});
    session.startAttempt().advance(130,0,0);
    return session.latest.summary;
  }
  const normal=fly(0), advanced=fly(-50), limit=fly(-80,40);
  assert.ok(fly(-60).stallAt>0);
  assert.ok(fly(-80).stallAt>0);
  assert.ok(advanced.distance>normal.distance && advanced.distance>limit.distance);
  assert.equal(advanced.stallAt,undefined);
  assert.equal(limit.stallAt,0); // Already beyond peak lift at the deck edge.
});
