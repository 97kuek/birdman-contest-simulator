import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { createFlight, REN_DESIGN } from '../src/domain/flight.js';
import { simulateWaterEntry } from '../src/domain/water-entry.js';
import { waterFairing, segmentArea } from '../src/domain/water-fairing.js';
import { waterImpulse, WATER_DENSITY } from '../src/domain/water-impulse.js';
import { GRAVITY, RADIANS_PER_DEGREE as DEG } from '../src/domain/units.js';
import { STEPS_PER_SECOND as HZ } from '../src/domain/simulation.js';

const hull = modelHull(createRenAircraft());
const cylinder = [-1,1].map(aft => ({ aft, width: .3, radius: .4, up: 0 }));
const dt = .01, zero = Array(7).fill(0);
const near = (a,b,tol = 1e-9) => assert.ok(Math.abs(a-b) <= tol, a + ' vs ' + b);

function immerse(body, height, pitch = 0, speed = 0) {
  const system = waterImpulse([88,88,88,1500,100,1600,.7], dt);
  const rates = [speed,...zero.slice(1)];
  system.reset(rates, zero);
  const volumes = body.apply(system, rates, { height }, null, 1, 0, Math.cos(pitch), Math.sin(pitch), dt);
  return { ...volumes, system };
}

test('聯の胴体断面は風防を含み、Blenderの下端と外形容積に一致する', () => {
  const frames = hull.water.fairing;
  assert.equal(frames.length, 13);
  near(Math.min(...frames.map(f => f.up - f.radius)), -.81, .005);
  near(waterFairing(frames, 0).envelope, 1.389, .001);
});

test('半没した楕円筒の浮力は排水重量に等しく、前後に傾けると復元する', () => {
  for (const h of [0,.1,.8,.999,1.2]) near(segmentArea(h)+segmentArea(-h), 1);
  const body = waterFairing(cylinder, 0);
  const { displaced, system } = immerse(body, 0);
  near(displaced, .09);
  near(system.rhs[2] / dt, displaced * WATER_DENSITY * GRAVITY);
  near(system.rhs[4], 0);
  const moment = angle => immerse(body, 0, angle).system.rhs[4];
  assert.ok(moment(.2) < 0);
  near(moment(.2), -moment(-.2));
});

test('流入水が運動量を持ち去り、満水後も身体と残留容積を保ち、浮上時は排水する', () => {
  const body = waterFairing(cylinder, .027, { pressureScale: 0, pilotVolume: .0545 });
  // Flood a symmetric bay in one step to put the entire added mass
  // at mid-height. Partial fills also couple pitch and forward velocity.
  const instant = immerse(waterFairing(cylinder, 8, { pressureScale: 0 }), -2, 0, 4);
  near(instant.flooded, .144);
  near(instant.system.solve()[0] * (88 + instant.flooded * WATER_DENSITY), 88 * 4);
  const first = immerse(body, -2);
  assert.ok(first.flooded > 0 && first.flooded < .0895);
  for (let i = 0; i < 500; i++) immerse(body, -2);
  const full = immerse(body, -2);
  near(full.displaced, .180);
  near(full.flooded, .0895);
  const lifted = immerse(body, 2);
  assert.ok(lifted.flooded < full.flooded && lifted.system.rhs[2] < 0);
  for (let i = 0; i < 1000; i++) immerse(body, 2);
  near(immerse(body, 2).flooded, 0);
});

test('無風の急降下では機首に働く動圧で潜り込みが減り、時間・周方向の細分化で収束する', () => {
  const flight = createFlight(REN_DESIGN, hull, { weather: 'calm' });
  flight.advanceTo(12, -1, 0, 203);
  const hit = flight.result.samples.at(-1);
  const run = (options, steps = 8) => simulateWaterEntry(hit, hull, steps, options).samples;
  const base = run(), mid = HZ/2;
  assert.ok(base[mid].pitch > run({ pressureScale: 0 })[mid].pitch + 20 * DEG);
  assert.ok(base.at(-1).height < run({ openingScale: 0 }).at(-1).height);
  for (const fine of [run({ sectors: 48 }), run({}, 16)]) {
    for (const i of [mid, base.length - 1]) {
      near(fine[i].pitch, base[i].pitch, .1 * DEG);
      near(fine[i].height, base[i].height, .01);
      near(fine[i].flooded, base[i].flooded, .001);
    }
  }
});
