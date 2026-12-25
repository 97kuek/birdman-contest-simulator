import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handContact, legForce, runnerDefaults, sharedAcceleration } from '../src/domain/runner-force.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { aircraftDynamics, releaseState } from '../src/domain/aircraft-dynamics.js';
import { launchProfile } from '../src/domain/launch.js';
import { trainerLaunch } from '../src/domain/trainer-launch.js';
import { boomCompliance } from '../src/domain/tail-boom.js';
import { boardingReaction, boardingLegs, toeOffTime, boardingEnd } from '../src/domain/trainer-pilot.js';
import { pilotInertia } from '../src/domain/pilot-shift.js';
import { GRAVITY } from '../src/domain/units.js';

const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const p=aircraftProfile('custom'),base=launchProfile();

test('走者の力と速度の関係、翼下面での摩擦、靴の摩擦、手放しの限界',()=>{
  const d=runnerDefaults;
  near(legForce(65,0,0,1),0);
  near(legForce(65,0,1,1),437.45);
  near(legForce(65,8.89/2,1,1),437.45/2);
  near(legForce(65,9,1,1),0);
  const wing=handContact(d,true,1,90,1e4,0,base.dropStep,base.forwardStep);
  near(wing.limit*base.forwardStep,d.wingFriction*(90-wing.limit*base.dropStep));
  const rear=handContact(d,false,1,0,1e4,0,0,1);
  near(rear.available,d.shoeFriction*d.mass*GRAVITY);
  const detached=handContact(d,false,0,0,500,0,0,1);
  near(sharedAcceleration(100,0,[detached])[0],0);
});

test('並走する3人と100kgの機体の加速度を連立し、握力不足や追従不能なら押力が下がる',()=>{
  const hand={limit:250,load:1,available:260,mass:65};
  const pushes=sharedAcceleration(100,1,[hand,hand,hand]);
  const a=(100+3*260)/(100+3*65);
  near(1+pushes.reduce((x,y)=>x+y)/100,a);
  for(const force of pushes) near(force,260-65*a,1e-5);
  const [weak,slow,strong]=sharedAcceleration(100,1,
    [{...hand,limit:10},{...hand,available:50},hand]);
  near(weak,10);
  near(slow,0);
  near(strong,260-65*(1+(10+strong)/100),1e-5);
});

test('実際の助走で乗員と補助者の力を分離し、手放し・離脚後は伝えない',()=>{
  const l=trainerLaunch(p,base,{weather:'day-easy'});
  const at=l.rampSampleAt;
  near(at(0).speed,0);
  assert.ok(at(.7).drive>at(1.7).drive);
  for(let i=0;i<3;i++) {
    assert.ok(at(.7).pushes[i]>at(1.7).pushes[i]);
    near(at(l.crew[i].handoff.at+.01).pushes[i],0);
  }
  for(let i=0;i<=100;i++) {
    const s=at(l.duration*i/100);
    near(s.pushes.reduce((a,b)=>a+b)*base.forwardStep,s.thrust);
    assert.ok(s.drive*base.forwardStep<=runnerDefaults.shoeFriction*s.normal+1e-7);
  }
  near(at(l.duration).drive,0);
  const slow=trainerLaunch(p,base,{weather:'day-easy',handling:{runner:{unloadedSpeed:7}}});
  assert.ok(slow.duration>l.duration && slow.speed<l.speed);
});

test('尾翼荷重が増すとブームの変形が取付角を下げ、剛体極限に収束する',()=>{
  const short=boomCompliance(aircraftProfile('custom',{boom:2.3}));
  const long=boomCompliance(aircraftProfile('custom',{boom:3}));
  assert.ok(long.anglePerNewton>short.anglePerNewton);
  const s={...releaseState(base,true,false,p),pitch:0,w:0,u:10.5,q:.15};
  const force=boomModulus=>{
    const m=aircraftDynamics(p.trainer,base,{weather:'calm',boomModulus});
    const loads=m.loadsAt(s,0);
    loads.groundFactor=1;
    return m.longitudinal(s,0,loads);
  };
  const soft=force(70e9),hard=force(90e9),rigid=force(Infinity);
  assert.ok(soft.boomAngle<hard.boomAngle && hard.boomAngle<0);
  assert.ok(soft.moment>hard.moment && hard.moment>rigid.moment);
  near(rigid.boomAngle,0);
  s.q=0;
  near(force(80e9).boomAngle,0);
});

test('左右別々の脚収納中も機体と脚の角運動量の時間変化が外力モーメントと一致',()=>{
  const flow=aircraftDynamics(p.trainer,base,{weather:'calm',freezePilot:true});
  assert.ok(boardingLegs(toeOffTime,-1)<.7 && boardingLegs(toeOffTime,1)===1);
  for(const t of [-.46,-.38,-.19,-.09,0,.04,.14,.19]) {
    const s={...releaseState(base,true,false,p),boardingTime:t,q:-.23};
    const {moment}=flow.longitudinal(s,t,flow.loadsAt(s,t));
    const dq=flow.rates(s,t,0,0).q;
    const H=dt=>pilotInertia(p,0,0,t+dt).pitch*(s.q+dt*dq)+boardingReaction(p,t+dt).momentum;
    near((H(1e-5)-H(-1e-5))/2e-5,moment,1e-4);
  }
  near(boardingReaction(p,boardingEnd).momentum,0);
});
