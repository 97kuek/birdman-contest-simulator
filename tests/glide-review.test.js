import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FlightRecords } from '../src/application/flight-records.js';
import { FlightSession } from '../src/application/flight-session.js';
import { glideTrace, readTrace, glideNote } from '../src/application/glide-review.js';
import { createRaceCommentary } from '../src/application/race-commentary.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { modelHull } from '../src/rendering/collision-hull.js';

function flight(distance, dh = 0, weather = 'day-easy') {
  const samples = Array.from({ length: 213 }, (_, i) => ({
    t:i/20, height:10 + dh - i/40, speed:10 - dh/2,
  }));
  return { distance, aircraftId:'ryukai', weather, samples };
}

test('リプレイは離台から4 Hzと着水点を保存。操作履歴は保存しない', () => {
  const current = glideTrace(flight(250,1));
  assert.deepEqual(current.points.at(-1), [10.6,5.7,9.5]);
  assert.equal(current.points.length,44);
  assert.deepEqual(readTrace(JSON.stringify(current),25000),current);
  assert.deepEqual(Object.keys(current), ['cm', 'points']);
  for (const text of ['bad','null',JSON.stringify(current),JSON.stringify({cm:1,points:[[0,1,10],[1,1,null]]})]) {
    assert.equal(readTrace(text,1),null);
  }
});

test('夜のQXは離台直後の失速判定が同じでも、その後の操作と姿勢に合わせて助言する', () => {
  const session = new FlightSession(modelHull(createQx25Aircraft()), 'night-easy', () => 0, undefined, 'qx25');
  const records = new FlightRecords(() => ({getItem(){}, setItem(){}}));
  const fly = pitch => {
    const { run } = session.startAttempt().advance(120, pitch, 0);
    const { summary } = session.latest;
    assert.ok(summary.stallAt < .5);
    if (pitch < 0) assert.ok(summary.distance > 20 && summary.distance < 30);
    return records.record(summary, run).note;
  };
  const down = fly(-1);
  assert.match(down, /機首が下がり.*↑.*離そう/);
  assert.doesNotMatch(down, /失速/);
  assert.match(fly(1), /失速.*↓.*離そう/);
  assert.doesNotMatch(fly(0), /失速|前回比|最低高度|迎角/);
});

test('短い操作と失速を長押しと区別し、左右の傾きには実際に入れた方向を示す', () => {
  const run = flight(122);
  run.inputs = [{ start:1, end:1.1, direction:1 }];
  for (const s of run.samples) s.stallExcess = s.t > 1 && s.t < 1.3 ? .05 : -.05;
  assert.doesNotMatch(glideNote(run), /失速|上げ続け/);
  for (const direction of [-1,1]) {
    run.turnInputs = [{ start:.2, end:5, direction }];
    for (const s of run.samples) s.bank = .15 * direction;
    assert.match(glideNote(run), direction === 1 ? /右.*→/ : /左.*←/);
  }
});

test('同じ機体・条件で再読込しても前回と更新前の自己ベストを別々に比較できる', () => {
  const items = new Map();
  const storage = () => ({getItem:k=>items.get(k),setItem:(k,v)=>items.set(k,v)});
  const first = new FlightRecords(storage);
  const a = flight(408.68), b = flight(243.24);
  assert.equal(first.record(a,a).review.last,null);
  assert.equal(first.record(b,b).change,-16544);
  first.record(a,a);
  const next = new FlightRecords(storage);
  const c = flight(281.22);
  assert.equal(next.bestMetres(c),408.68);
  const score = next.record(c,c);
  assert.equal(score.change,3798);
  assert.equal(score.review.last.cm,24324);
  assert.equal(score.review.record.cm,40868);
  assert.equal(next.record(c,c),score);
  assert.equal(next.bestMetres({...c,aircraftId:'custom'}),null);
  assert.equal(next.bestMetres({...c,weather:'night-easy'}),null);
});

test('端末への保存に失敗してもセッション中は飛行を比べられる', () => {
  const records = new FlightRecords(()=>{ throw Error('storage denied'); });
  const a = flight(301.32), b = flight(318.13);
  records.record(a,a);
  const score = records.record(b,b);
  assert.equal(score.review.record.cm,30132);
  assert.equal(score.review.last.cm,30132);
  assert.equal(score.best,31813);
});

test('応援は100 mごとと自己ベストへの接近・通過で一度ずつ。岸の警告を優先する', () => {
  const signals = [];
  const commentator = createRaceCommentary(350,s=>signals.push(s));
  for (const [t,distance] of [0,100,200,300,325,345,350,351,330,352,400,390,410].entries()) {
    commentator.airborne({t,distance});
  }
  assert.deepEqual(signals,['100','200','300','near','best','400']);
  const hazard = createRaceCommentary(299,s=>signals.push(s));
  assert.match(hazard.airborne({t:30,distance:300}, true), /岸/);
  hazard.airborne({t:31,distance:306});
  hazard.airborne({t:36,distance:360});
  assert.equal(signals.length,6);
});
