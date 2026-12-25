import { readFlightInstruments } from '../src/domain/flight-instruments.js';
import { toeOffTime } from '../src/domain/trainer-pilot.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readModel } from '../analysis/model-fixture.js';
import { FlightSession, rampSample } from '../src/application/flight-session.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { launchProfile, rampAt, RAMP_LENGTH } from '../src/domain/launch.js';
import { trainerLaunch } from '../src/domain/trainer-launch.js';
import { poseAt, simulateFlight } from '../src/domain/flight.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { createLaunchCrew } from '../src/rendering/crew.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol, a+' != '+b);
function takeoff(design={},handling={},direction=0) {
  const p=aircraftProfile('custom',design);
  return trainerLaunch(p,launchProfile(1,0,direction,p.deckClearance,p.mass),{weather:'calm',handling});
}

test('総重量が同じでも主翼とパイロットの前後移動で機首下げの強さが逆に変わる',()=>{
  const standard=takeoff().releaseMotion;
  for(const direction of [-1,1]) {
    const wing=takeoff({mount:50*direction}).releaseMotion;
    const seat=takeoff({seat:50*direction}).releaseMotion;
    assert.ok((standard.q-wing.q)*direction>rad);
    assert.ok((seat.q-standard.q)*direction>rad);
    assert.ok((standard.pitch-wing.pitch)*direction>0);
    assert.ok((seat.pitch-standard.pitch)*direction>0);
  }
  const heavy=takeoff({pilot:68}).releaseMotion;
  assert.ok(heavy.u<standard.u && heavy.w<standard.w);
});

test('左右の支持を別々に抜く。無風では早く離す側を入れ替えるとロールと翼端変位が鏡像になる',()=>{
  const left=takeoff({},{leftEarly:.5}), right=takeoff({},{rightEarly:.5});
  const a=left.releaseMotion,b=right.releaseMotion;
  assert.ok(left.crew[0].handoff.at<left.crew[2].handoff.at);
  const mid=rampAt(left,(left.crew[0].handoff.at+left.crew[2].handoff.at)/2);
  assert.equal(mid.leftSupport,0);
  assert.ok(mid.rightSupport>0 && mid.bank<0);
  assert.ok(a.bank<0 && a.leftTip!==a.rightTip);
  near(a.bank,-b.bank);
  near(a.p,-b.p);
  near(a.leftTip,b.rightTip);
  near(a.leftTipRate,b.rightTipRate);
  near(a.pitch,b.pitch);
  near(a.q,b.q);
});

test('翼持ちの位置、握る位置、抜き方が変わると手放しと離台姿勢が変わる',()=>{
  const base=takeoff(), edge=base.releaseMotion;
  const inward=takeoff({},{station:2.5});
  assert.ok(inward.crew[0].handoff.travel>base.crew[0].handoff.travel);
  // Moving the runners changes hand-off even when the pitch effect is small.
  assert.ok(Math.abs(inward.releaseMotion.q-edge.q)>.0005);
  assert.ok(Math.abs(inward.releaseMotion.pitch-edge.pitch)>.0001);
  for (const launch of [takeoff({},{grip:.78}),takeoff({},{fade:.3})]) {
    assert.ok(Math.abs(launch.releaseMotion.q-edge.q)>.001);
    assert.ok(Math.abs(launch.releaseMotion.pitch-edge.pitch)>.0005);
    assert.ok(Math.abs(launch.crew[0].handoff.travel-base.crew[0].handoff.travel)>.02);
  }
  const at=t=>rampAt(base,t);
  const hand=base.crew[0].handoff.at;
  assert.ok(at(hand-.2).leftSupport>at(hand-.05).leftSupport);
  assert.ok(at(hand-.05).leftSupport>0);
  assert.ok(at(hand+.01).leftSupport===0 && at(hand+.01).thrust>0);
  const end=at(base.duration);
  assert.equal(end.thrust+end.normal+end.leftSupport+end.rightSupport,0);
  near(end.travel,RAMP_LENGTH);
  assert.ok(at(0).leftTip<0 && end.leftTip>0);
});

test('3Dの翼持ちと胴体係は計算上の手放し地点から減速し、台の内側で止まる',async()=>{
  const crew=createLaunchCrew(await readModel('ground-crew.glb'));
  for(const heading of [-30,0,30]) {
    const l=takeoff({mount:-40,span:28},{leftEarly:.3},heading);
    for(const [i,r] of l.crew.entries()) {
      const {at,travel,speed,duration}=r.handoff;
      const stop=travel+.5*speed*duration;
      assert.ok(stop<=r.limit+1e-6);
      near(l.timeAtTravel(travel),at);
      for(const [t,s] of [[at,travel],[l.duration+1.1,stop]]) {
        crew.update(l,t);
        const position=crew.group.children[i].position;
        near(position.x,r.startX+s*l.rightStep);
        near(position.z,r.startZ-s*l.forwardStep);
      }
    }
  }
});

test('実プレイと単独計算で同じ離台状態を使い、姿勢・速度・翼の変形を連続させる',()=>{
  const p=aircraftProfile('custom',{mount:-30,seat:15,pilot:55});
  const hull=modelHull(trainerModel()(p)),weather='day-easy';
  const session=new FlightSession(hull,weather,()=>0,undefined,'custom',undefined,{design:p.trainer});
  session.select(weather,15);
  const attempt=session.startAttempt(),l=session.launch;
  const ramp=rampSample(l,weather,l.duration,0,p);
  const first=attempt.advance(l.duration,0,0).sample;
  const independent=simulateFlight(p.trainer,hull,{weather,direction:15}).samples[0];
  for(const k of ['right','forward','height','groundSpeed','verticalSpeed','pitch','pitchRate','bank','rollRate','bodyShift']) {
    near(ramp[k],first[k]);
    near(independent[k],first[k]);
  }
  for(const k of ['leftTip','rightTip','leftTwist','rightTwist']) near(ramp.wing[k],first.wing[k]);
  assert.equal(session.launch,l);
  session.select(weather,-10);
  assert.notEqual(session.launch,l);
});

test('実機照合用の向かい風は台上から連続し、昼・無風には混入しない',()=>{
  const p=aircraftProfile('custom'),hull=modelHull(trainerModel()(p));
  const ref=trainerLaunch(p,launchProfile());
  const sample=t=>rampSample(ref,'reference',t,0,p);
  near(sample(ref.duration).headwind,1.05);
  near(sample(0).headwind,.55,.002);
  const run=simulateFlight(p.trainer,hull,{weather:'reference'});
  near(run.samples[0].headwind,sample(ref.duration).headwind);
  near(run.samples.find(s=>s.forward>40).headwind,1.5);
  assert.ok(run.samples.every(s=>s.updraft===0 && s.bodyShift===0));
  for(const weather of ['calm','day-easy']) {
    const launch=trainerLaunch(p,launchProfile(),{weather});
    assert.equal(launch.trialWind,null);
    const ramp=rampSample(launch,weather,launch.duration,0,p);
    const s=simulateFlight(p.trainer,hull,{weather}).samples[0];
    for(const k of ['headwind','updraft','speed','boardingTime','shift','pitchRate','verticalSpeed']) near(s[k],ramp[k]);
  }
});

test('足が荷重を支えている間は離脚が遅れ、収納開始後は足からの力が消える',()=>{
  const p=aircraftProfile('custom');
  const [light,loaded]=['head','calm'].map(weather=>trainerLaunch(p,launchProfile(),{weather}));
  const before=l=>l.rampSampleAt(l.duration-.5).normal;
  assert.ok(before(loaded)>before(light));
  assert.ok(loaded.releaseMotion.boardingTime<light.releaseMotion.boardingTime);
  for(const launch of [light,loaded]) {
    const t=launch.duration-launch.releaseMotion.boardingTime+toeOffTime;
    assert.ok(launch.rampSampleAt(t-.06).normal>0);
    for(const time of [t+.01,launch.duration]) {
      const s=launch.rampSampleAt(time);
      near(s.normal,0);
      near(s.drive,0);
    }
  }
});

test('無入力でも竜海の離台窓でピトー指示と機首下げを再現する',()=>{
  const p=aircraftProfile('custom');
  const run=simulateFlight(p.trainer,modelHull(trainerModel()(p)),{weather:'reference'});
  const {launch}=run;
  const pitot=readFlightInstruments(run.samples[0]).airspeed;
  // TORICA 2025FlightLog.csv, 3.90 ± .20 s. Interpolate the game's
  // recorded poses here, independently of the 120 Hz inverse analysis.
  const times=[-.143,-.087,-.031,.025,.076,.134,.185];
  const pitch=t=>t<0?launch.rampSampleAt(launch.duration+t).pitch:poseAt(run,t).pitch;
  const centre=times.reduce((a,t)=>a+t,0)/times.length;
  const slope=times.reduce((s,t)=>s+(t-centre)*pitch(t),0)
    /times.reduce((s,t)=>s+(t-centre)**2,0)/rad;
  near(pitot,7.99,.10);
  near(slope,-14.407,1);
  assert.ok(Math.abs(pitch(0)/rad+.194)<.5);
});
