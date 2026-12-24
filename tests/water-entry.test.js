import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { createFlight, REN_DESIGN, waterRunoutPose } from '../src/domain/flight.js';
import { projectRotor, rotorImpactFraction } from '../src/domain/water-contact.js';
import { simulateWaterEntry, waterEntry } from '../src/domain/water-entry.js';
import { waterPoint, waterImpulse, speedAt } from '../src/domain/water-impulse.js';
import { waterWing } from '../src/domain/water-wing.js';
import { FlightSession } from '../src/application/flight-session.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const aircraft = createRenAircraft();
const hull = modelHull(aircraft);
const { rotor } = hull.water;
const near = (a, b, tol = 1e-8) => assert.ok(Math.abs(a-b) < tol, [a,b].join(' vs '));

test('接水位置は回転中の羽根の全頂点と一致し、水平の羽根は下端に触れない', () => {
  const blades = aircraft.getObjectByName('propeller').children;
  for (const pitch of [-.35, .04]) for (const bank of [-.4, 0, .55]) {
    for (const propellerAngle of [0, .3, Math.PI / 2, 6.2]) {
      let min = Infinity;
      for (const blade of blades) {
        const v = blade.geometry.attributes.position;
        for (let i = 0; i < v.count; i++) {
          const x = v.getX(i), y = v.getY(i);
          const side = x*Math.cos(propellerAngle) - y*Math.sin(propellerAngle);
          const up = rotor.up + y*Math.cos(propellerAngle) + x*Math.sin(propellerAngle);
          const depth = (up*Math.cos(bank) - side*Math.sin(bank))*Math.cos(pitch) - (rotor.aft + v.getZ(i))*Math.sin(pitch);
          min = Math.min(min, depth);
        }
      }
      near(projectRotor({bottom:Infinity},rotor,{pitch,bank,propellerAngle}).bottom,min);
    }
  }
  const at = propellerAngle => projectRotor({bottom:-1.16}, rotor, {pitch:-.35,bank:0,propellerAngle});
  assert.ok(at(0).propellerContact);
  assert.ok(!at(Math.PI/2).propellerContact);
});

test('両端が乾いた時間刻みの途中でも羽根が最初に触れる時刻を見つける', () => {
  const pitch = -.4, bank = 0;
  const pose = propellerAngle => ({ pitch, bank, propellerAngle, height: 1.42 });
  const shape = p => projectRotor({ bottom: Infinity }, rotor, p);
  const a = pose(-.14), b = pose(.14);
  const f = rotorImpactFraction(rotor, a, b, shape(a), shape(b));
  assert.ok(a.height + shape(a).bottom > 0 && b.height + shape(b).bottom > 0);
  assert.ok(f > 0 && f < .5);
  near(a.height + shape(pose(-.14+.28*f)).bottom, 0, 1e-6);
});

test('翼端が後ろに流れる高速旋回でも、複数点の水抵抗だけで運動エネルギーは増えない', () => {
  const inertia = [88,88,88,1600,106,1706,.75];
  const solver = waterImpulse(inertia,1/120);
  const energy = u => inertia.reduce((sum,m,i)=>sum + .5*m*u[i]**2,0);
  for (const yaw of [-5,-1,0,1,5]) for (const k of [1,1e3,1e6]) {
    const u = [10,2,-3,.6,-.25,yaw,18];
    solver.reset(u, u.map(()=>0));
    for (const x of [-16,0,14]) {
      const p = waterPoint(x,1,-1,.8,.6,1,0);
      for (const row of [p.forward,p.right,p.vertical]) solver.apply(row,k*Math.abs(speedAt(row,u)));
    }
    solver.apply([1,0,0,0,1,0,-.2], k);
    assert.ok(energy(solver.solve(true)) < energy(u));
  }
});

test('支持限界と曲げ限界を別に判定し、負方向の荷重で索を引き切らない', () => {
  const failure = (moment, force) => {
    const wing = waterWing({ limitMoment: 955, supportCapacity: 803 }, 1, 16.1, 8.4);
    for (let i=0; i<60; i++) wing.advance(moment,force,0,0,0,0,1/120);
    return wing.failureMode;
  };
  assert.equal(failure(100,850),'support');
  assert.equal(failure(100,-850),null);
  assert.equal(failure(-1000,300),'bending');
});

test('聯の旋回着水で左右の反応が対応し、刻みを半分にしても破断側と水上姿勢が安定する', () => {
  for (const sign of [-1,1]) {
    const flight = createFlight(REN_DESIGN,hull,{weather:'calm'});
    flight.advanceTo(30,0,0,300);
    flight.advanceTo(150,0,sign,0);
    const contact = flight.result.samples.at(-1);
    assert.ok(sign * contact.contactSide > 16);
    const pose = t => waterRunoutPose(contact,t,hull,'calm');
    const early = pose(.758);
    assert.ok(early.verticalSpeed > -5 && early.verticalSpeed < -3);
    assert.ok(sign * (early.heading - contact.heading) > .25);
    assert.ok(Math.abs(early.track - contact.track) < .1);
    const end = pose(4);
    assert.deepEqual(pose(.758),early);
    const fine = simulateWaterEntry(contact,hull,16);
    const ref = fine.samples.at(-1);
    near(end.bank,ref.bank,.005);
    near(end.pitch,ref.pitch,.005);
    near(end.heading,ref.heading,.005);
    assert.deepEqual([end.wing.leftFailure,end.wing.rightFailure],fine.modes);
    assert.ok(fine.samples.every(s=> Math.abs(s.verticalSpeed)<6 && Math.abs(s.bank)<.6 && Math.abs(s.pitch)<.7));
  }
});

test('急降下着水では水に入った羽根が減速し、停止前後のコマ送りでも逆転しない', () => {
  const flight = createFlight(REN_DESIGN,hull,{weather:'calm'});
  flight.advanceTo(12,-1,0,203);
  const contact = flight.result.samples.at(-1);
  assert.equal(contact.propellerContact,true);
  near(contact.height + projectRotor({ bottom: Infinity },rotor,contact).bottom,0);
  const at = t => waterEntry(contact,hull,t);
  const p = at(.5), h = 1e-6;
  // Blade phase at impact depends on the entire acceleration history.
  // Observe both a wet pass and the following dry interval.
  let wet, dry;
  for (let i = 1; i <= 120; i++) {
    const sample = at(i / 240);
    if (sample.wetFraction > .1) wet ??= sample;
    if (wet && sample.wetFraction === 0) dry ??= sample;
  }
  assert.ok(wet && dry && wet.rpm < contact.rpm && dry.rpm < wet.rpm);
  assert.ok(p.rpm > 0 && p.rpm < dry.rpm && p.rpm < contact.rpm / 3);
  near(p.rpm * RAD_PER_RPM, (at(.5+h).propellerAngle - at(.5-h).propellerAngle)/(2*h),.001);
  let angle = contact.propellerAngle;
  for (let i=1;i<=3840;i++) {
    const sample = at(i/960);
    assert.ok(sample.rpm >= 0 && sample.propellerAngle >= angle - 1e-10);
    angle = sample.propellerAngle;
  }
  assert.equal(at(4).rpm,0);
});

test('水上の衝突判定は再生時刻の直後まで進み、巻き戻しと一括シークで同じ位置に止まる', () => {
  const contact = { heading:0,track:0,bank:0,pitch:0,groundSpeed:8,verticalSpeed:-.5,
    shift:0,height:.5,forward:0,right:0 };
  const run = { samples: [contact], weather:'calm' };
  let checks = 0;
  const session = new FlightSession([[-1,-.5],[1,-.5]],'calm',()=>0,undefined,'ryukai',(_,b)=>{
    checks++;
    return b.forward > 1 ? 0 : null;
  });
  const first = session.waterPose(run,.01);
  assert.equal(checks,1);
  const end = session.waterPose(run,4);
  near(end.forward,1,.001);
  assert.equal(end.groundSpeed,0);
  assert.deepEqual(session.waterPose(run,.01),first);
  assert.deepEqual(session.waterPose({...run},4),end);
});

test('胴体6軸・軸回転込み7軸で水圧の各項が元の運動方程式を満たす', () => {
  const dt = 1/960;
  for (const n of [6,7]) {
    const inertia = [88,88,88,1600,106,1706,.75].slice(0,n);
    const rates = [7,1,-2,.3,-.7,.4,15].slice(0,n);
    const damping = [0,0,0,.7,1.4,2.5,0].slice(0,n);
    const loads = [
      [[.2,-.3,.9,.5,-.7,.8,0], 3200, -170],
      [[-.5,.3,.8,-1,.3,.25,0], 970, 63],
      [[0,0,1,-4,.8,0,0], 0, 500],
      [[.4,.2,-.3,.6,.9,-1,.7], 490, 13],
    ];
    const solver = waterImpulse(inertia, dt);
    solver.reset(rates, damping);
    for (const args of loads) solver.apply(...args);
    const next = solver.solve();
    for (let i = 0; i < n; i++) {
      let force = 0;
      for (const [row, resistance, source] of loads) {
        const speed = next.reduce((sum, v, j) => sum + row[j]*v, 0);
        force += row[i] * (source - resistance*speed);
      }
      near(inertia[i] * ((1 + dt*damping[i])*next[i] - rates[i]), dt*force, 1e-10);
    }
  }
});

test('竜海とQX-25は緩降下の着水で前転せず、強い降下ではより深く沈む', async () => {
  const { createAircraft } = await import('../src/rendering/aircraft.js');
  const { createQx25Aircraft } = await import('../src/rendering/aircraft/qx25.js');
  for (const [id,build] of [['ryukai',createAircraft],['qx25',createQx25Aircraft]]) {
    const body = modelHull(build());
    const session = new FlightSession(body,'day-easy',()=>0,undefined,id);
    function landing(input,steps) {
      session.prepareAttempt(0);
      const { run } = session.startAttempt().advance(95,input,0,0);
      const contact = run.samples.at(-1);
      return simulateWaterEntry(contact,body,steps).samples;
    }
    const normal = landing(0,1), reference = landing(0,4), hard = landing(-1,1);
    assert.ok(normal.every(pose => Math.abs(pose.pitch) < Math.PI/8));
    assert.ok(Math.abs(normal.at(-1).pitch) < .12);
    assert.ok(Math.min(...hard.map(p=>p.height)) < Math.min(...normal.map(p=>p.height)));
    near(normal.at(-1).pitch,reference.at(-1).pitch,.025);
    near(normal.at(-1).vForward,0);
  }
});
