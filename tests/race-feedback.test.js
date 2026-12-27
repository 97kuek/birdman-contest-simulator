import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trialFor} from '../src/domain/time-trial.js';
import {ghostPace} from '../src/application/trial-ghost.js';
import {raceSplits} from '../src/application/race-splits.js';
import {trialReview} from '../src/application/trial-review.js';
import {chartWindow} from '../src/rendering/aircraft/ren-gps.js';
import {leaderboard} from '../src/application/competition.js';

const easy=trialFor('day-easy');
test('ゴーストの往路と復路を混同せず旋回中は秒差を隠す',()=>{
  const pace=ghostPace(t=>({forward:easy.line+10*Math.min(t,42-t,20)}),easy,42,2);
  const sample={forward:easy.line+150,courseLeg:1};
  assert.equal(pace(sample,14.25),-.75);
  assert.equal(pace({...sample,turnSide:1},21),undefined);
  assert.equal(pace({...sample,courseLeg:2},28),1);
  assert.equal(pace({...sample,courseLeg:2,forward:easy.buoy},22),0);
  assert.equal(pace({...sample,courseLeg:3},42),undefined);
});
test('名大TTと聯の自己ベスト、ゴースト、ローカル順位を別々に扱う',()=>{
  const mem=new Map();
  const store=()=>({getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)});
  const records=leaderboard(store), runs=raceSplits(store);
  const ren={aircraftId:'ren',weather:'day-easy',courseId:easy.id};
  const nu={...ren,aircraftId:'nagoya'};
  assert.equal(runs.load(ren),undefined);
  runs.save({...ren,courseTime:83,splits:[0,48,83].map(score=>({score}))});
  records.add(ren,83,0);
  records.add(nu,75,0);
  assert.equal(runs.load(nu),undefined);
  assert.equal(runs.load(ren),83);
  assert.deepEqual(records.read(ren).map(r=>r.cs),[8300]);
  assert.deepEqual(records.read(nu).map(r=>r.cs),[7500]);
});
test('結果のタイム短縮は改善が最も大きい区間に結びつける',()=>{
  const last={turnAt:24,courseTime:74,splits:[10,54,84].map(elapsed=>({elapsed}))};
  const report=trialReview({duration:89,samples:[last]},{score:79,turnAt:25,splits:[0,49,79]});
  assert.equal(report.highlight,'旋回で 4.0 秒短縮');
  assert.equal(report.moment.title,'旋回');
  assert.deepEqual(report.sections.map(s=>s.gain),[1,4,0]);
  const miss=trialReview({duration:7,samples:[{splits:[],courseLeg:0}]});
  assert.equal(miss.moment.title,'離台');
  assert.match(miss.advice,/青旗/);
});
test('GPSは旋回で拡大し、最大の横ずれでも機体とポールを表示範囲に保つ',()=>{
  for(const level of ['easy','normal','hard']) {
    const route=trialFor('day-'+level), scale=336/(route.buoy+320);
    for(const right of [-229,0,229]){
      const sample={forward:route.buoy,right};
      const {x,y,zoom}=chartWindow(route,sample,scale);
      assert.ok(zoom>1.5);
      assert.ok(x<=0 && y<=0 && 360*zoom+x>=360 && 384*zoom+y>=384);
      for(const r of [0,right]){
        const px=(180+scale*r)*zoom+x;
        assert.ok(px>10 && px<350);
      }
    }
  }
});
