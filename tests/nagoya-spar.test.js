import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { GRAVITY, RAD_PER_RPM } from '../src/domain/units.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { renPanels, REN_STRUCTURE, spanRatio, wingHinge } from '../src/domain/ren-wing.js';
import { recoverRenLoads } from '../src/domain/ren-spar.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { loadAircraftTemplate } from '../src/rendering/aircraft/model.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren-model.js';
import { fitNagoya } from '../src/rendering/aircraft/nagoya.js';

const profile=aircraftProfile('nagoya'), plane=profile.propulsion;
const scale=spanRatio(plane);
const near=(a,b,error=.001)=>assert.ok(Math.abs(a-b)<error,a+' vs '+b);
function cruise() {
  const dynamics=poweredFlightDynamics(profile,{edgeRight:0,edgeForward:0},'calm',0);
  return dynamics.loadsAt({height:1e6,forward:0,right:0,pathLength:0,u:plane.speed,v:0,w:0,
    p:0,q:0,r:0,bank:0,pitch:0,heading:0,elevatorDeg:0,omega:plane.rpm*RAD_PER_RPM},0);
}

test('名大TTは張線を使わずに設計速度で釣り合い、翼根から外の荷重だけが曲げに寄与する',()=>{
  const {structure:s}=cruise();
  assert.equal(s.leftTension,0);
  assert.equal(s.rightTension,0);
  near(s.leftTipAcceleration,0);
  near(s.rightTipAcceleration,0);
  const root=wingHinge(plane),half=plane.span/2;
  near(root,.4);
  // Independent strip sum for 1 g elliptic lift and tapered mass.
  let bending=0;
  const count=20000;
  for(let i=0;i<count;i++){
    const x=(i+.5)/count;
    const lift=plane.mass*GRAVITY/2*4/Math.PI*Math.sqrt(1-x*x);
    const weight=REN_STRUCTURE.halfMass*scale*GRAVITY*(1-.8*x)/.6;
    bending+=Math.max(0,x*half-root)*(lift-weight)/count;
  }
  near(s.leftMoment,bending,.01);
  near(s.rightMoment,bending,.01);
  near(s.limitMoment,bending*2.25,.01);
  assert.equal(s.failedSide,null);
});

test('名大TTは同じ総荷重でも翼端に集中するとその側だけが折れる',()=>{
  const load=(panel,sign,side)=>{
    const loads=cruise();
    loads.left.forces.fill(0);
    loads.right.forces.fill(0);
    loads[side].forces[panel]=sign*420;
    const motion={p:0,q:0,normal:0,leftTipRate:0,rightTipRate:0};
    recoverRenLoads(loads,motion,0,0,0,scale,plane.cantilever);
    return loads.structure;
  };
  for(const side of ['left','right'])for(const sign of [-1,1]){
    assert.equal(load(0,sign,side).failedSide,null);
    const outer=load(renPanels.length-1,sign,side);
    assert.equal(outer.failureMode,'bending');
    assert.equal(outer.failedSide,side);
    assert.equal(outer[side+'Tension'],0);
    assert.ok(outer[side+'Support']<outer.supportCapacity);
  }
});

test('名大TTの翼根折れは左右と上下で対称。描画と接水判定が同じ支点を持ち、聯の原型は変えない',async()=>{
  const template=await loadAircraftTemplate('ren');
  const model=createRenAircraft(template,'nagoya');
  fitNagoya(model);
  for(const [aircraft,root] of [[model,.4],[createRenAircraft(template),8.4]]){
    const hull=modelHull(aircraft);
    for(const [name,sign] of [['left',-1],['right',1]]){
      const tip=hull.wingTips[name];
      const length=Math.abs(tip[2])-root;
      near(tip[6],-sign*length*.5);
      near(tip[8],tip[6]);
      near(tip[7],length*Math.sin(Math.PI/3));
      near(tip[9],-tip[7]);
    }
  }
});
