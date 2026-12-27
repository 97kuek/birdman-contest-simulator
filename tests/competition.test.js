import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leaderboard, RANKED_WIND } from '../src/application/competition.js';
import { FlightSession } from '../src/application/flight-session.js';
import { FlightRecords } from '../src/application/flight-records.js';

const event = { aircraftId: 'ryukai', weather: 'day-easy' };
test('半センチ付近でも結果とランキングの距離が一致する', () => {
  const board = leaderboard(() => null);
  const distance = 2.675;
  const score = new FlightRecords(() => null).record({...event, distance});
  board.add(event, distance, 0);
  assert.equal(score.metres, '2.67');
  assert.equal(board.read(event)[0].cm, score.best);
});

test('ランキングは上位5試技をcm単位で残し、機種と時間帯をまとめても重複しない', () => {
  const memory = new Map();
  const store = () => ({ getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) });
  const board = leaderboard(store);
  for (const distance of [31, 85, 86, 76, 12]) board.add(event, distance, 0);
  assert.equal(board.add(event, 85.004, 1), 2);
  assert.equal(board.add(event, 30, 2), null);
  assert.deepEqual(leaderboard(store).read(event).map(r => r.cm), [8600,8500,8500,7600,3100]);
  const other = { ...event, aircraftId: 'qx25', weather:'night-easy' };
  assert.deepEqual(board.read(other),board.read(event));
  assert.equal(board.add(other,90,0),1);
  assert.deepEqual(leaderboard(store).read(event).map(r=>r.cm),[9000,8600,8500,8500,7600]);
  assert.deepEqual(board.read({...event,weather:'night-hard'}),[]);
  assert.deepEqual(board.read({...event,aircraftId:'custom'}),[]);
});

test('保存が禁止されていても同じタブの試技は比較できる', () => {
  const board = leaderboard(() => { throw new Error('denied'); });
  board.add(event, 45, 3);
  assert.equal(board.read(event)[0].cm, 4500);
});

test('競技では風の位相を揃え、短い試技は自由飛行のリプレイを上書きしない', () => {
  const session = new FlightSession([[-1,-.45],[1,-.45],[0,.5]], event.weather, () => 9);
  const attempt = session.startAttempt();
  assert.equal(session.options.gustOffset, 9);
  const first = attempt.advance(120, 0, 0);
  assert.equal(first.phase, 'touchdown');
  session.prepareAttempt(RANKED_WIND);
  session.select(event.weather, 3);
  assert.equal(session.options.gustOffset, RANKED_WIND);
  session.select(event.weather, 0);
  const practice = session.startAttempt({ keepHistory: false });
  assert.equal(practice.advance(120, 0, 0).phase, 'touchdown');
  assert.equal(session.latest.run, first.run);
});

test('リング完走時間は短い順で、従来の距離記録と混ざらない', () => {
  const ren = { ...event, aircraftId: 'ren', rotorMode: 'oblique' };
  const old = JSON.stringify([{ cm: 19880, angle: 0, time: 5 }]);
  const board = leaderboard(() => ({ getItem: () => old }));
  assert.deepEqual(board.read(ren), []);
  assert.equal(board.add(ren, 33.125, 0), 1);
  assert.equal(board.add(ren, 34, 0), 2);
  assert.equal(board.add(ren, 32, 0), 1);
  assert.deepEqual(board.read(ren).map(r => r.cs), [3200,3313,3400]);
});

test('端末でも輪くぐりの得点と飛距離を分離し、得点にはcm換算を適用しない',()=>{
  const data=new Map();
  const storage=()=>({getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)});
  const rings={...event,activity:'rings',date:'2026-03-01',wind:1}, board=leaderboard(storage);
  board.add(event,246.75,0);
  board.add(rings,325,1);
  assert.deepEqual(board.read({...rings,date:'2026-03-10'}),[]);
  board.add(rings,330,0);
  assert.equal(board.add(rings,375,0),null);
  assert.deepEqual(leaderboard(storage).read(rings).map(r=>r.points),[330,325]);
  assert.deepEqual(leaderboard(storage).read(event).map(r=>r.cm),[24675]);
});
