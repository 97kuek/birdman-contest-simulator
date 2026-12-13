import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { createFlight, REN_DESIGN, waterRunoutPose } from '../src/domain/flight.js';
import { waterImpact } from '../src/domain/water-entry.js';
import { windAt } from '../src/domain/weather.js';
import { wingSplashTracker } from '../src/domain/wing-splash.js';
import { lakeSpray, MAX_WING_RINGS } from '../src/rendering/lake-spray.js';

test('水位の変化と翼の降下を合わせて接水時刻を補間し、水面付近では連発しない', () => {
  const hits = [], station = wingSplashTracker(hits, 12, {});
  const at = (t, y, level) => station(t, { right: 3*t, forward: 4*t }, 0, 1, 1, 12, y, level);
  at(0, .03, 0);
  at(.02, -.01, .02);
  const [first] = hits;
  const near = (a,b) => assert.ok(Math.abs(a-b)<1e-9);
  near(first.time,.01);
  near(first.sink,3);
  near(first.level,.01);
  near(first.right,-.97);
  near(first.forward,-11.96);
  near(first.vRight,3);
  near(first.vForward,4);
  at(.03,.005,0);
  at(.04,-.005,0);
  assert.equal(hits.length,1);
  at(.05,.05,0);
  at(.06,-.05,0);
  assert.equal(hits.length,2);
});

test('聯の左右旋回で後から反対側の翼が水を打ち、巻き戻すと未来の接水は消える', () => {
  const hull = modelHull(createRenAircraft());
  for (const turn of [-1,1]) {
    const flight = createFlight(REN_DESIGN, hull, { weather: 'calm' });
    flight.advanceTo(30,0,0,300);
    flight.advanceTo(150,0,turn,0);
    const hit = flight.result.samples.at(-1);
    const at = t => waterRunoutPose(hit,t,hull,'calm').splashes;
    assert.ok(hit.contactSide * turn > 16);
    const full = at(4);
    assert.ok(full.every(s => s.time > .1));
    const tip = full.find(s => s.station * turn < -16);
    assert.ok(tip.time > 1.8 && tip.time < 2);
    assert.ok(tip.sink > 4 && tip.sink < 5);
    assert.ok(!at(tip.time-.001).some(s => s.station === tip.station));
    assert.deepEqual(at(2.1), full.filter(s => s.time <= 2.1));
    const pose = waterRunoutPose(hit,tip.time,hull,'calm');
    const side = (tip.right-pose.right)*Math.cos(pose.heading) - (tip.forward-pose.forward)*Math.sin(pose.heading);
    assert.ok(side * turn < -15);
  }
});

test('水しぶきは向きと再生時刻で決まり、軽量表示でも波紋の位置が変わらない', () => {
  const hits = Array.from({length: 12}, (_, i) => ({
    time: 2+i*.001, right: 3, forward: 7, level: 0, sink: 5, vRight: 3, vForward: 4,
  }));
  for (const compact of [false,true]) {
    const spray = lakeSpray(compact);
    const render = age => spray.update(age,1,hits,Math.PI/2);
    assert.equal(render(2.2), MAX_WING_RINGS);
    const [ring] = spray.rings;
    assert.ok(Math.abs(ring.x+7) < 1e-9 && Math.abs(ring.y+3) < 1e-9);
    assert.equal(spray.mesh.count, compact ? 72 : 144);
    const first = spray.mesh.instanceMatrix.array.slice();
    assert.ok(first.every(Number.isFinite));
    for (const t of [1.9,4,-1]) {
      assert.equal(render(t),0);
      assert.equal(spray.mesh.visible,false);
    }
    render(2.2);
    assert.deepEqual(spray.mesh.instanceMatrix.array, first);
  }
});

test('翼端の入水速度には重心の降下・ロール・ピッチと水粒子の上昇を一度ずつ含める', () => {
  const contact = { height: 1, right: -2, forward: 71, heading: 0, bank: 0, pitch: 0,
    contactSide: 12, contactAft: 2, contactLevel: 0, verticalSpeed: -.5, rollRate: .1, pitchRate: -.1 };
  assert.ok(Math.abs(waterImpact(contact).strikeSpeed - 1.5) < 1e-12);
  assert.equal(waterImpact({ ...contact, rollRate: -.1 }).strikeSpeed, 0);
  const { waves, strikeSpeed } = waterImpact({ ...contact, waveWeather: 'day-hard', gustOffset: 3, windTime: 7 });
  const water = waves.sample(10, 69, 7, 0, {});
  assert.ok(Math.abs(strikeSpeed - 1.5 - water.up) < 1e-12);
});

test('初回と後続の飛沫は各接水点の風で流れ、軽量表示と巻き戻しでも位置が一致する', () => {
  const hit = { time: 2, right: 3, forward: 7, level: 0, sink: 4, vRight: 2, vForward: 6 };
  const t = .2, startTime = 13, gustOffset = 1.25;
  function position(compact, weather, event) {
    const spray = lakeSpray(compact);
    spray.touch({ x: -7, y: 0, z: -3 }, { x: -1, y: 0, z: 0 }, { weather, startTime, gustOffset, groundSpeed: 6 });
    const frame = age => {
      spray.update(age, 1, [hit], Math.PI/2);
      assert.ok(spray.mesh.count > 0);
      return spray.mesh.instanceMatrix.array.slice(12, 15);
    };
    const first = frame(event + t);
    frame(event + .1);
    assert.deepEqual(frame(event + t), first);
    return first;
  }
  for (const event of [0, hit.time]) {
    const still = position(false, 'calm', event);
    const windy = position(false, 'night-hard', event);
    assert.deepEqual(position(true, 'night-hard', event), windy);
    const wind = windAt('night-hard', { right: 3, forward: 7, height: .5, gustOffset }, startTime + event);
    const drift = t - (1 - Math.exp(-1.6*t))/1.6;
    for (const [i, velocity] of [wind.headwind, wind.updraft, wind.crosswind].entries())
      assert.ok(Math.abs(windy[i] - still[i] - velocity*drift) < 1e-6);
  }
});
