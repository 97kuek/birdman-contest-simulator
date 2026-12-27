import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { flaperon, flaperonDegrees, flapCoverage } from '../src/domain/flaperon.js';
import { createFlight, NAGOYA_DESIGN } from '../src/domain/flight.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { RAD_PER_RPM, RADIANS_PER_DEGREE } from '../src/domain/units.js';

const plane = aircraftProfile('nagoya');
const level = {
  u: plane.cruiseSpeed, v: 0, w: 0, p: 0, q: 0, r: 0, pitch: 0, bank: 0, heading: 0, right: 0,
  forward: 0, height: 100, omega: plane.propulsion.rpm * RAD_PER_RPM, elevatorDeg: 0,
};
const model = profile => poweredFlightDynamics(profile, { edgeForward: 0, edgeRight: 0 }, 'calm', 0);

test('名大TTのフラッペロンは外翼の一部だけに作用し、ラダーに連動して左右逆に動く', () => {
  assert.equal(plane.flaperon, flaperon);
  assert.equal(aircraftProfile('ren').flaperon, undefined);
  const half = plane.span / 2;
  assert.equal(flapCoverage({ start: 1, end: 5 }, half), 0);
  assert.equal(flapCoverage({ start: 8, end: 12 }, half), 1);
  const tip = flapCoverage({ start: 11, end: 13 }, half);
  assert.ok(tip > .5 && tip < 1);
  for (const side of [-1, 1]) {
    assert.equal(flaperonDegrees(0, side), 0);
    assert.equal(flaperonDegrees(side * plane.rudderLimitDeg, side), -flaperon.up);
    assert.equal(flaperonDegrees(side * plane.rudderLimitDeg, -side), flaperon.down);
  }
});

test('右全舵で左翼の揚力が増して右にロールし、追加の抗力が生じる。逆舵では荷重が左右対称', () => {
  const m = model(plane);
  const straight = m.loadsAt(level, 0);
  const right = m.loadsAt(level, 0, 1);
  const left = m.loadsAt(level, 0, -1);
  assert.ok(right.left.lift > straight.left.lift && right.right.lift < straight.right.lift);
  assert.ok(right.drag > straight.drag && right.rollMoment > 0);
  assert.equal(left.right.lift, right.left.lift);
  assert.equal(left.left.drag, right.right.drag);
  assert.equal(left.rollMoment, -right.rollMoment);
  assert.equal(left.structure.leftMoment, right.structure.rightMoment);
  const fixed = model({ ...plane, flaperon: undefined });
  assert.equal(fixed.loadsAt(level, 0, 1).rollMoment, 0);
  // Actual cable travel wins over the requested direction, including on
  // a cached load from the previous command.
  const held = { ...level, rudderDeg: -plane.rudderLimitDeg };
  assert.deepEqual(m.rates(held, 0, 0, 1, right), m.rates(level, 0, 0, -1, left));
  assert.equal(right.rollMoment, left.rollMoment);
});

test('名大TTの操舵2秒で左右にバンクでき、舵を戻すと連動面も中立になる', () => {
  const hull = [[-1, -.45], [1, -.45], [7, .4], [0, .9, 13], [0, .9, -13]];
  for (const side of [-1, 1]) {
    const flight = createFlight(NAGOYA_DESIGN, hull, { weather: 'calm', ringCourse: true, courseId: 'tt' });
    flight.advanceTo(12);
    flight.advanceTo(14, 0, side);
    const s = flight.current();
    const bank = side * s.bank / RADIANS_PER_DEGREE;
    assert.ok(bank > 4 && bank < 10);
    assert.ok(s.wing.utilization < 1);
    assert.equal(s.elevatorDeg, 0);
    flight.advanceTo(14.1);
    assert.equal(flaperonDegrees(flight.current().rudderDeg, side), 0);
  }
});

test('名大TTの操舵が実際の後縁を上下させ、聯の形状に影響しない',async()=>{
  const {createRenAircraft}=await import('../src/rendering/aircraft/ren-model.js');
  const {loadAircraftTemplate}=await import('../src/rendering/aircraft/model.js');
  const {fitNagoya}=await import('../src/rendering/aircraft/nagoya.js');
  const {modelHull}=await import('../src/rendering/collision-hull.js');
  const template=await loadAircraftTemplate('ren');
  const nu=createRenAircraft(template,'nagoya');
  const ren=createRenAircraft(template);
  fitNagoya(nu);
  nu.userData.poseMechanisms({rudderDeg:12.5,wing:{leftTip:0,rightTip:0},t:0});
  const surfaces=[];
  nu.traverse(m=>{
    if(m.name==='wing-panel' && m.morphTargetInfluences?.length===6){
      const side=m.userData.wingSide;
      assert.equal(Math.sign(m.morphTargetInfluences[4]),-side);
      const flap=m.geometry.morphAttributes.position[4];
      assert.ok(flap.array.some(v=>v<-.01));
      surfaces.push(m);
    }
  });
  assert.ok(surfaces.length>=4);
  nu.userData.poseMechanisms({rudderDeg:0});
  assert.ok(surfaces.every(s=>s.morphTargetInfluences[4]===0));
  const wings=modelHull(nu).wingTips;
  assert.ok(Math.abs(wings.right[2]-wings.left[2]-26)<.01);
  assert.equal(ren.getObjectByName('main-wing').scale.x,1);
  assert.equal(ren.getObjectByName('wing-panel').geometry.morphAttributes.position.length,4);
});

test('名大TTの左右の実メッシュがヒンジ周りを回り、低速両下げと旋回を合成する',async()=>{
  const {Vector3}=await import('three');
  const {createRenAircraft}=await import('../src/rendering/aircraft/ren-model.js');
  const {loadAircraftTemplate}=await import('../src/rendering/aircraft/model.js');
  const {fitNagoya}=await import('../src/rendering/aircraft/nagoya.js');
  const craft=createRenAircraft(await loadAircraftTemplate('ren'),'nagoya');
  fitNagoya(craft);
  for(const side of [-1,1]) {
    const mesh=craft.getObjectsByProperty('name','wing-panel').find(m=>
      m.userData.wingSide===side && m.geometry.attributes.uv && Math.abs(m.geometry.attributes.position.getX(0))<10);
    const p=mesh.geometry.attributes.position;
    const at=i=>mesh.getVertexPosition(i,new Vector3());
    const section=Array.from({length:p.count},(_,i)=>i).filter(i=>Math.abs(p.getX(i)-side*10.7)<.01)
      .sort((a,b)=>p.getZ(a)-p.getZ(b));
    const [a,b]=section.slice(-2);
    const pose=(speed,rudderDeg)=>craft.userData.poseMechanisms({speed,rudderDeg,t:0});
    pose(9,0);
    const ref=at(b).sub(at(a)), leading=at(section[0]);
    for(const [speed,rudder] of [[6,0],[7,0],[8.5,12.5],[6,12.5],[6,-12.5],[9,0]]) {
      pose(speed,rudder);
      const d=at(b).sub(at(a));
      const angle=Math.atan2(ref.y*d.z-ref.z*d.y,ref.dot(d))/RADIANS_PER_DEGREE;
      assert.ok(Math.abs(d.length()-ref.length())<1e-7);
      assert.ok(Math.abs(angle-flaperonDegrees(rudder,side,speed))<.001);
      assert.ok(at(section[0]).distanceTo(leading)<1e-8);
    }
  }
});
