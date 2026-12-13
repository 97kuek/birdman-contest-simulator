import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lakeModes, lakeWaves, PLATFORM_YAW, surfaceAt } from '../src/domain/lake-waves.js';
import { breezeAt } from '../src/domain/lake-breeze.js';
import { WEATHER } from '../src/domain/weather.js';
import { createFlight, BASE_DESIGN, QX25_DESIGN, REN_DESIGN, waterRunoutPose } from '../src/domain/flight.js';
import { geometryAt, hullAtControls, projectRotor } from '../src/domain/water-contact.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const near = (a, b, tol=1e-8) => assert.ok(Math.abs(a-b)<tol, a+' vs '+b);

test('昼夜6条件でワールド座標と発進軸の波が一致し、深部ほど水粒子の速度が減衰する', () => {
  for (const [weather, { field }] of Object.entries(WEATHER)) {
    const waves = lakeWaves(weather, 12.4);
    if (!field) {
      assert.equal(waves,null);
      continue;
    }
    const angle = Math.atan2(field.cross,field.head);
    const c = Math.cos(PLATFORM_YAW), s = Math.sin(PLATFORM_YAW);
    for (let i=0; i<32; i++) {
      const right = i*5-80, forward = i*24-36, t = i*4.231;
      const x = right*c-forward*s, z = -right*s-forward*c;
      const wind = breezeAt(field,right,forward,t,12.4);
      const scale = (.13+.64*Math.hypot(wind.headwind,wind.crosswind)) *
        (1+.14*Math.cos(.1*right+.07*forward-.27*t)+.1*Math.cos(.04*right-.12*forward+.31*t));
      let expected = 0, up = 0;
      for (const mode of lakeModes) {
        const dx = Math.cos(angle)*mode.x - Math.sin(angle)*mode.z;
        const dz = Math.sin(angle)*mode.x + Math.cos(angle)*mode.z;
        const phase = mode.k*(x*dx+z*dz) - mode.omega*t + mode.phase;
        expected += mode.amplitude*Math.sin(phase);
        up -= mode.omega*mode.amplitude*Math.cos(phase);
      }
      const top = waves.sample(right,forward,t,0,{});
      near(top.level,expected*scale);
      near(top.up,up*scale);
      assert.ok(Math.abs(top.level)<waves.bound);
      const deep = waves.sample(right,forward,t,-20,{});
      near(deep.level,top.level);
      assert.ok(Math.hypot(deep.forward,deep.right,deep.up) < 1e-6);
    }
  }
});

test('機首を90°回したときは接水位置と流速の両方を機首軸へ変換する', () => {
  const waves = lakeWaves('night-hard',4.27);
  const surface = surfaceAt(waves, { heading:Math.PI/2, right:3, forward:51 }, 10);
  const flow = surface.at(-2,13,-.2,{});
  const world = waves.sample(5,38,10,-.2,{});
  near(flow.forward,world.right);
  near(flow.right,-world.forward);
  near(flow.level,world.level);
  near(flow.up,world.up);
});

test('水平な機体でも高い波が当たる側の翼端から接水する', () => {
  const hull = { planar: [[0,-1]], spatial: [[0,-1,-14],[0,-1,14]] };
  for (const side of [-1,1]) {
    const surface = { bound:.02, at: (_,x) => side*x*.001 };
    const shape = geometryAt(0,hull,0,surface);
    assert.equal(shape.contactSide,14*side);
    near(shape.bottom,-1.014);
  }
});

test('波の空力連成だけを外し、3機で波との交点と巻き戻しの再現性を確認する', () => {
  for (const [design, factory] of [[BASE_DESIGN,createAircraft],[QX25_DESIGN,createQx25Aircraft],[REN_DESIGN,createRenAircraft]]) {
    const hull = modelHull(factory()), weather = 'day-hard', gustOffset = 7.25;
    const run = waves => {
      const flight = createFlight(design, hull, { weather,gustOffset,waves, waveResponse: { airMotion:false, surfaceRelief:false } });
      flight.advanceTo(150,0,0,0);
      return flight.result;
    };
    const flat = run(false), sea = run(true);
    const contact = sea.samples.at(-1);
    assert.notEqual(contact.t,flat.duration);
    assert.equal(flat.samples.at(-1).contactLevel,undefined);
    assert.deepEqual(sea.samples[41], { ...flat.samples[41], waveWeather: weather });
    const level = lakeWaves(weather,gustOffset).sample(sea.contactRight,sea.contactForward,contact.windTime ?? contact.t);
    near(level,contact.contactLevel);
    assert.equal(Math.sign(sea.duration-flat.duration),-Math.sign(level));
    const body = hull.water ?? hull;
    const geometry = hullAtControls(body,contact.rudderDeg,contact.elevatorDeg,contact.wing);
    const surface = surfaceAt(lakeWaves(weather,gustOffset),contact,contact.windTime ?? contact.t);
    const shape = geometryAt(contact.pitch,geometry,contact.bank,surface);
    if (body.rotor) projectRotor(shape,body.rotor,contact);
    near(contact.height + shape.bottom,0);
    const pose = t => waterRunoutPose(contact,t,hull,weather);
    const early = pose(.027);
    assert.equal(pose(4).groundSpeed,0);
    assert.deepEqual(early,pose(.027));
    const still = waterRunoutPose({ ...contact,waveWeather:undefined },.5,hull,weather);
    assert.ok(Math.abs(pose(.5).verticalSpeed-still.verticalSpeed)>1e-5);
  }
});

test('聯の羽根が先に当たる急降下でも接水点の波高と時刻を使う', () => {
  const hull = modelHull(createRenAircraft());
  const flight = createFlight(REN_DESIGN,hull,{weather:'day-normal',gustOffset:7.25});
  flight.advanceTo(20,-1,0,203);
  const run = flight.result, hit = run.samples.at(-1);
  assert.equal(hit.propellerContact,true);
  const waves = lakeWaves(run.weather,run.gustOffset);
  near(hit.contactLevel,waves.sample(run.contactRight,run.contactForward,hit.windTime));
  near(hit.height + projectRotor({bottom:Infinity,surface:surfaceAt(waves,hit,hit.windTime)},hull.water.rotor,hit).bottom,0);
  const pose = waterRunoutPose(hit,.05,hull,run.weather);
  assert.ok(pose.wetFraction>0 && pose.rpm < hit.rpm);
  // Check for the dry interval as the two blades pass horizontal.
  // Its exact timing depends on rotor phase at first contact.
  const dry = Array.from({ length: 7 }, (_, i) => waterRunoutPose(hit,(10+i)/120,hull,run.weather))
    .find(s => Math.abs(Math.cos(s.propellerAngle - s.bank)) < .12);
  assert.ok(dry && dry.wetFraction === 0);
  // The nose now rises under water pressure. The opposite blade enters
  // later and emerges again instead of remaining submerged.
  const next = waterRunoutPose(hit,.25,hull,run.weather);
  assert.ok(next.wetFraction > .15 && next.rpm < dry.rpm);
  assert.ok(Math.cos(next.propellerAngle - next.bank) > .9);
  assert.equal(hit.airWeather, run.weather);
  // Hold water level and density fixed. A spatial wind must be resampled
  // rather than carrying stale CG readings forward as the aircraft turns.
  const stale = { ...hit, headwind: 12, crosswind: -5, updraft: 3 };
  const resampled = waterRunoutPose(stale, .05, hull, run.weather);
  near(resampled.rpm, pose.rpm);
  near(resampled.pitch, pose.pitch);
  const flat = { ...hit, waveWeather: undefined };
  const shifted = { ...flat, forward: flat.forward + 25 };
  const base = waterRunoutPose(flat, .05, hull, run.weather);
  const moved = waterRunoutPose(shifted, .05, hull, run.weather);
  assert.ok(Math.abs(moved.rpm - base.rpm) > .001);
  assert.ok(Math.abs(moved.pitch - base.pitch) > 1e-9);
  assert.equal(waterRunoutPose(hit,.55,hull,run.weather).wetFraction, 0);
});

test('艇の支持面は点極限で波高と一致し、船首反転で傾斜の符号が反転する', () => {
  const waves = lakeWaves('day-hard', 1.25);
  const pose = { right: -22, forward: 92, heading: .41, speed: 0 };
  const pad = { length: 4.4, beam: 1.7, lag: .23 };
  let pointEnergy = 0, hullEnergy = 0;
  for (let i=0; i<100; i++) {
    const t = i * .17;
    const point = waves.support(pose, t, { length: 0, beam: 0, lag: 0 });
    near(point.height, waves.sample(pose.right, pose.forward, t));
    const a = waves.support(pose, t, pad);
    const b = waves.support({ ...pose, heading: pose.heading + Math.PI }, t, pad);
    near(a.height, b.height);
    near(a.along, -b.along);
    near(a.across, -b.across);
    pointEnergy += point.height ** 2;
    hullEnergy += a.height ** 2;
  }
  assert.ok(hullEnergy > 0 && hullEnergy < pointEnergy);
  const moving = { ...pose, speed: 8 };
  assert.notDeepEqual(waves.support(moving, 5, pad), waves.support(pose, 5, pad));
  const instant = { ...pad, lag: 0 };
  assert.deepEqual(waves.support(moving, 5, instant), waves.support(pose, 5, instant));
});

test('静止空気と水粒子の法線速度は平均水面で一致し、水平速度は逆向きになる', () => {
  const waves = lakeWaves('day-hard', 2.75);
  const still = { headwind: 0, crosswind: 0, updraft: 0 };
  for (const height of [0, .3, 1.2, 2]) {
    const point = { right: 17, forward: 54, height };
    const water = waves.sample(point.right, point.forward, 7, -height, {});
    const air = waves.airAt(point, 7, still);
    // Air components are incoming. Water components are velocities.
    near(air.updraft, water.up);
    near(air.headwind, water.forward);
    near(air.crosswind, water.right);
    if (!height) near(air.effectiveLevel, water.level);
  }
});

test('傾いた翼の波の面平均と水平風による鉛直速度補正が数値積分と一致する', () => {
  const field = 'night-normal', offset = 1.25, waves = lakeWaves(field, offset);
  const t = 13, position = { right: 64, forward: -21, height: .6 };
  const wind = { headwind: .7, crosswind: -.42, updraft: .1 };
  const axes = { cp: .96, sp: .28, cb: .8, sb: -.6, ch: 0, sh: 1 };
  const patch = { width: 4.2, chord: .89, offset: .24 };
  const exact = waves.airAt(position, t, wind, axes, patch);
  // Freeze the envelope at the centre. Symmetric quadrature over a
  // projected rectangle is independent of the closed-form sinc filter.
  const n = 100, ref = breezeAt(WEATHER[field].field, position.right, position.forward, t, offset);
  const group = (x,y) => 1 + .14*Math.cos(.1*x+.07*y-.27*t) + .1*Math.cos(.04*x-.12*y+.31*t);
  let level = 0, up = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = patch.chord*((i+.5)/n-.5), y = patch.width*((j+.5)/n-.5) + patch.offset;
    const right = position.right + x*axes.cp + y*axes.sp*axes.sb, forward = position.forward - y*axes.cb;
    const sample = waves.airAt({ right, forward, height: position.height }, t, wind, null, null, ref);
    const weight = group(position.right,position.forward) / group(right,forward) / (n*n);
    level += sample.effectiveLevel * weight;
    up += (sample.updraft - wind.updraft) * weight;
  }
  near(exact.effectiveLevel, level, 2e-6);
  near(exact.updraft, wind.updraft + up, 5e-6);
  const still = waves.airAt(position, t, { headwind:0, crosswind:0, updraft:0 }, axes, patch, ref);
  const shifted = dt => {
    const right = position.right - wind.crosswind*dt, forward = position.forward - wind.headwind*dt;
    return waves.airAt({ ...position,right,forward }, t, wind, axes, patch, ref).effectiveLevel
      * group(position.right,position.forward)/group(right,forward);
  };
  near(exact.updraft - wind.updraft - still.updraft, (shifted(.0001)-shifted(-.0001))/.0002);
});

test('3機で波に伴う風と有効水位を分け、連成後の接水位置を点の波高で再確認する', () => {
  for (const [design, factory] of [[BASE_DESIGN,createAircraft],[QX25_DESIGN,createQx25Aircraft],[REN_DESIGN,createRenAircraft]]) {
    const hull = modelHull(factory()), weather = 'day-normal', gustOffset = 22;
    function run(waveResponse, split = false) {
      const flight = createFlight(design, hull, {weather, gustOffset, waveResponse});
      if (split) flight.advanceTo(5,0,0,0);
      flight.advanceTo(150,0,0,0);
      return flight.result;
    }
    const baseline = run({ airMotion:false, surfaceRelief:false });
    const clearance = run({ airMotion:false });
    const air = run({ surfaceRelief:false });
    const both = run();
    assert.notEqual(clearance.samples[100].height, baseline.samples[100].height);
    assert.notEqual(air.samples[100].updraft, baseline.samples[100].updraft);
    assert.notEqual(both.samples[100].height, air.samples[100].height);
    assert.deepEqual(both.samples.at(-1), run(undefined,true).samples.at(-1));
    const hit = both.samples.at(-1);
    near(lakeWaves(weather,gustOffset).sample(both.contactRight,both.contactForward,hit.windTime ?? hit.t),hit.contactLevel);
    if (design === REN_DESIGN) {
      // With leading-edge gusts the 480 Hz reference gives 27.728 ms.
      near(baseline.duration - both.duration, .027728, .0002);
      assert.ok(!hit.propellerContact);
    }
  }
});

test('前縁での鉛直風は各波の減衰境界の上下でも全成分の計算と一致する', () => {
  const waves = lakeWaves('day-hard', 1.25);
  const axes = { cp: .96, sp: .28, cb: .8, sb: -.6, ch: 0, sh: 1 };
  const edge = { width: 3.1, chord: 0, offset: -.15 };
  const wind = { headwind: 1.25, crosswind: -.8, updraft: .04 };
  for (const { k } of lakeModes) {
    for (const shift of [-1e-6, 0, 1e-6]) {
      const point = { right: -7, forward: 3, height: (12 + shift) / k };
      const full = waves.airAt(point, 11, wind, axes, edge);
      const gust = waves.airAt(point, 11, wind, axes, { ...edge, verticalOnly: true });
      assert.deepEqual(gust, { ...wind, updraft: full.updraft, effectiveLevel: 0 });
    }
  }
  assert.deepEqual(waves.airAt({ right: 0, forward: 0, height: 20 }, 0, wind), { ...wind, effectiveLevel: 0 });
});
