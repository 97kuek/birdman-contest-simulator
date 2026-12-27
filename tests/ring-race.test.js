import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courseById } from '../src/domain/courses.js';
import { ringRace } from '../src/domain/ring-race.js';
import { raceSplits } from '../src/application/race-splits.js';
import { FlightSession } from '../src/application/flight-session.js';

const center = { centered:true }, miss = { miss:'右' };

test('加速枠は操縦で消費し、連続中心で2秒、3秒、4秒と回復する', () => {
  const race = ringRace(courseById(1));
  assert.equal(race.power(0,1),0);
  assert.equal(race.power(203,1),203);
  for(let i=0;i<960;i++) assert.equal(race.power(300,1/120),300);
  assert.equal(race.power(300,1/120),203);
  const before = race.snapshot();
  for(const t of [11,21,31]) race.cross(center,t);
  assert.equal(before.splits.length,0);
  assert.deepEqual(race.snapshot().splits.map(s => s.streak),[1,2,3]);
  assert.equal(Math.round(race.snapshot().sprint),9);
  race.cross(miss,40);
  assert.equal(race.finished,false);
  race.cross(center,51);
  const final = race.snapshot();
  assert.equal(final.courseTime,52);
  assert.equal(final.splits.at(-1).streak,1);
  assert.equal(final.missed,1);
  assert.equal(final.centers,4);
  race.cross(miss,65);
  assert.deepEqual(race.snapshot(),final);
});

test('完走に必要な数を通れるうちは立て直せる。放置では完走できない', () => {
  const race = ringRace(courseById(1));
  race.cross(miss,12);
  race.cross(miss,22);
  assert.equal(race.finished,false);
  race.cross(miss,32);
  assert.equal(race.finished,true);
  assert.equal(race.snapshot().courseTime,null);
  const hull = [[-1,-.45],[1,-.45],[7,.4],[0,.9,-16.1],[0,.9,16.1]];
  for (const watts of [203,300]) {
    const session = new FlightSession(hull,'day-easy',()=>0,undefined,'ren');
    const run = session.startAttempt({ringCourse:true,courseId:1,keepHistory:false});
    const { sample } = run.advance(70,0,0,watts);
    assert.equal(sample.missed,3);
    assert.ok(sample.courseMiss);
    assert.equal(sample.courseTime,null);
    const coast = run.coastAfterFinish(1);
    assert.ok(coast.forward > sample.forward);
    assert.deepEqual(coast.splits,sample.splits);
  }
});

test('自己ベストの区間タイムのみ保存し、遅い記録で上書きしない', () => {
  const memory = new Map();
  const storage = () => ({getItem:k=>memory.get(k), setItem:(k,v)=>memory.set(k,v)});
  const reference = raceSplits(storage);
  const condition = { weather:'day-easy', courseId:1 };
  assert.equal(reference.load(condition),undefined);
  const finish = {t:50, right:14, forward:348, courseTime:48, splits:[{score:11},{score:21}]};
  reference.save(finish);
  reference.save({...finish,courseTime:49});
  const replay = raceSplits(storage);
  assert.equal(replay.load(condition),48);
  assert.equal(replay.delta(2,20),-1);
  assert.deepEqual(Object.keys(JSON.parse([...memory.values()][0])),['score','splits']);
  assert.equal(replay.load({...condition,courseId:2}),undefined);
  assert.equal(replay.load({...condition,weather:'night-easy'}),undefined);
});
