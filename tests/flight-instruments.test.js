import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlightSession } from '../src/application/flight-session.js';
import { gaugeFraction, readFlightInstruments } from '../src/domain/flight-instruments.js';
import { scenarioClimate, soundSpeed } from '../src/domain/atmosphere.js';
import { lakeEcho, quantizeRange } from '../src/domain/ultrasonic.js';
import { lakeWaves } from '../src/domain/lake-waves.js';
import { poseAt } from '../src/domain/flight.js';

const datum = { t: 1, height: 3, bottomHeight: 2.55, pitch: 0, bank: 0, heading: 0,
  track: 0, groundSpeed: 10, verticalSpeed: 0, updraft: 0, headwind: 0, pitchRate: 0 };
const read = overrides => readFlightInstruments({ ...datum, ...overrides });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' vs ' + b);

test('上部のピトーはプローブ軸上の流速とピッチ角速度に応答する', () => {
  close(read({ headwind: 1.2 }).airspeed, 11.2);
  close(read({ track: Math.PI / 3 }).airspeed, 5);
  close(read({ pitch: Math.PI / 6, verticalSpeed: 3, updraft: 1 }).airspeed, 10 * Math.cos(Math.PI / 6) + 1);
  assert.ok(read({ pitchRate: 0.5 }).airspeed < read({}).airspeed);
  assert.equal(read({ headwind: -12 }).airspeed, 0);
});

test('胴体下の測距は機体の傾き、照射方向と8 mの上限に従う', () => {
  assert.equal(read({ height: 8.442, groundSpeed: 0 }).ultrasonicRange, 8);
  // The moving receiver lengthens the return path beyond 8 m.
  assert.equal(read({ height: 8.442 }).ultrasonicRange, null);
  assert.equal(read({ height: 8.45 }).ultrasonicRange, null);
  assert.equal(read({ height: 2, bank: Math.PI }).ultrasonicRange, null);
  const level = read({});
  assert.ok(read({ bank: Math.PI / 6 }).ultrasonicRange > level.ultrasonicRange);
  assert.ok(read({ pitch: Math.PI / 12 }).ultrasonicRange > read({ pitch: -Math.PI / 12 }).ultrasonicRange);
  close(read({ bottomHeight: 0.01 }).altitude, level.altitude);
});

test('高度と音は台上・高空・切替帯・水面直上で各計器の状態を使う', () => {
  const session = new FlightSession([[-1, -0.45], [1, -0.45]], 'head');
  const deck = readFlightInstruments(session.onDeck);
  close(deck.barometricAltitude, 10.6);
  assert.ok(deck.ultrasonicRange < 1);
  assert.equal(deck.source, 'pressure');
  assert.equal(deck.toneHz, 0);
  for (const [groundSpeed, toneHz] of [[8.5, 440], [10, 880], [11, 1320]]) {
    const high = read({ height: 11, groundSpeed });
    assert.equal(high.source, 'pressure');
    assert.equal(high.altitude, high.barometricAltitude);
    assert.equal(high.toneHz, toneHz);
    assert.equal(high.intervalSeconds, 0.9);
  }
  const middle = read({ height: 1.4 });
  assert.equal(middle.source, 'blended');
  assert.ok(middle.altitude > Math.min(middle.ultrasonicRange, middle.barometricAltitude));
  assert.ok(middle.altitude < Math.max(middle.ultrasonicRange, middle.barometricAltitude));
  const low = read({ height: 0.64 });
  assert.equal(low.source, 'ultrasonic');
  close(low.altitude, low.ultrasonicRange);
  assert.ok(low.intervalSeconds < middle.intervalSeconds);
  assert.equal(read({ height: 0.64, bottomHeight: 0 }).toneHz, 0);
});

test('同じ試技のリプレイを巻き戻すと同じ計器値を返す', () => {
  const run = new FlightSession([[-1, -0.45], [1, -0.45]], 'cross').reference;
  const times = [0, 1.13, 7.1, run.duration];
  const expected = times.map(t => readFlightInstruments(poseAt(run, t)));
  for (let i = times.length - 1; i >= 0; i--) {
    assert.deepEqual(readFlightInstruments(poseAt(run, times[i])), expected[i]);
  }
});

test('超音波の往復時間は送受信位置の移動に応じ、2 cm未満は気圧に戻る', () => {
  const mount = { forward: 0, up: 0 }, c = 343;
  for (const verticalSpeed of [-4, 0, 3]) {
    const pose = { ...datum, verticalSpeed, groundSpeed: 0 };
    close(lakeEcho(pose, mount, null, c), datum.height / (1 + verticalSpeed/c));
  }
  for (const speed of [1,10,15]) {
    const distance = datum.height / (1 - (speed/c)**2);
    close(lakeEcho({ ...datum, groundSpeed:speed }, mount, null, c), distance);
    close(lakeEcho({ ...datum, groundSpeed:0, crosswind:speed }, mount, null, c), distance);
  }
  assert.equal(quantizeRange(.019),null);
  assert.equal(quantizeRange(.02),.02);
  assert.equal(quantizeRange(.129),.12);
  assert.equal(read({ height:.45, groundSpeed:0 }).source,'pressure');
});

test('傾斜したセンサーは重心直下でなく、反射時刻に音軸が波面に達した点を測る', () => {
  const c = soundSpeed(scenarioClimate('day-hard',7.25).celsius), mount = { forward:.32, up:-.442 };
  const s = { ...datum, right:42, forward:31, heading:1.3, track:1.3, pitch:.12, bank:-.27, windTime:19.2 };
  const waves = lakeWaves('day-hard',7.25);
  const distance = lakeEcho(s,mount,waves,c);
  // Independent check: find the scattering point along the transmitted ray,
  // then verify the length of the returning sound path to the moving receiver.
  const cp = Math.cos(s.pitch), sp = Math.sin(s.pitch), cb = Math.cos(s.bank), sb = Math.sin(s.bank);
  const ch = Math.cos(s.heading), sh = Math.sin(s.heading);
  const f = mount.forward*cp - mount.up*sp*cb, y = mount.up*sb;
  const z = s.height + mount.forward*sp + mount.up*cp*cb;
  const travel = s.groundSpeed * 2*distance/c;
  let low = 0, high = 8;
  for (let i = 0; i < 45; i++) {
    const d = .5*(low+high), along = f - travel + d*sp*cb, side = y - d*sb;
    const level = waves.sample(s.right + along*sh + side*ch, s.forward + along*ch - side*sh, s.windTime - (2*distance-d)/c);
    if (z - d*cp*cb > level) low = d;
    else high = d;
  }
  const back = Math.hypot(low*cp*cb,low*sb,travel-low*sp*cb);
  close(distance,(low+back)/2);
  assert.equal(read({ ...s, waveWeather:'day-hard', gustOffset:7.25 }).ultrasonicRange,quantizeRange(distance));
});

test('波の頂点だけが浅い照射線を横切るときは手前の交点を返す', () => {
  const pitch = Math.acos(.01);
  const waves = { bound:.12, sample: (_,forward) => .12*Math.cos(Math.PI*(forward-1)) };
  const pose = { ...datum, groundSpeed:0, height:.11, pitch, forward:0, right:0 };
  const range = lakeEcho(pose, {forward:0, up:0}, waves, 343);
  assert.ok(range > 0 && range < 1);
  close(pose.height - .01*range, waves.sample(0,range*Math.sin(pitch)));
});

test('湖面の位相を再生で復元し、計器の高度・音の間隔に反映する', () => {
  const session = new FlightSession([[-1,-.45],[1,-.45]], 'day-hard', () => 7.25);
  session.prepareAttempt();
  session.startAttempt().advance(session.launch.duration + 120,0,0);
  const run = session.latest.run;
  const samples = run.samples.filter(s => s.height > .6 && s.height < 1.4);
  assert.ok(samples.length > 3);
  let observed = false;
  for (const sample of samples.reverse()) {
    const replay = poseAt(run,sample.t);
    assert.equal(replay.waveWeather,'day-hard');
    const meter = readFlightInstruments(replay);
    assert.equal(meter.ultrasonicRange,readFlightInstruments(sample).ultrasonicRange);
    const flat = readFlightInstruments({ ...replay, waveWeather:undefined });
    if (meter.altitude !== flat.altitude && meter.intervalSeconds !== flat.intervalSeconds) observed = true;
  }
  assert.ok(observed);
});

test('機上計器の速度・高度の目盛りは中点と上下限を守る', () => {
  assert.equal(gaugeFraction('airspeed', 7.5), .5);
  assert.equal(gaugeFraction('altitude', 6), .5);
  assert.equal(gaugeFraction('airspeed', 18), 1);
  assert.equal(gaugeFraction('altitude', -1), 0);
});
