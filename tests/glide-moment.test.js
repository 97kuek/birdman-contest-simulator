import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlight, BASE_DESIGN } from '../src/domain/flight.js';
import { QX25_DESIGN, aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { decisiveMoment } from '../src/application/glide-moment.js';
import { flareWindow } from '../src/application/glide-skills.js';
import { momentLines } from '../src/presentation/replay-note.js';

test('水面までの時間だけで引き起こしを勧めず、傾きと失速余裕と速度を確認する',()=>{
  const s={t:8,bottomHeight:1,verticalSpeed:-.6,speed:10,stallExcess:-.075};
  assert.ok(flareWindow(s,10));
  assert.ok(flareWindow(s,10,{approach:'low',low:true}));
  assert.ok(!flareWindow(s,10,{approach:'imminent',low:true}));
  for(const change of [{pitchRate:.05},{speed:12},{stallExcess:-.01},{bank:-.3},{bottomHeight:2},{verticalSpeed:-2},{verticalSpeed:0},{speed:8.5}])
    assert.ok(!flareWindow({...s,...change},10));
});

test('竜海とQXの同じ風で、無操作と合図から0.25秒遅れて短く引いた飛行を比較する',()=>{
  for(const [design,model] of [[BASE_DESIGN,createAircraft()],[QX25_DESIGN,createQx25Aircraft()]]){
    const hull=modelHull(model);
    const cruise=aircraftProfile(design.aircraftId).cruiseSpeed;
    for(const weather of ['day-easy','head','sunset-easy']){
      const launch=()=>createFlight(design,hull,{weather});
      const neutral=launch();
      neutral.advanceTo(90);
      const sample=neutral.result.samples.find(s=>flareWindow(s,cruise));
      assert.ok(sample,weather);
      const next=launch();
      next.advanceTo(sample.t+.25);
      next.advanceTo(sample.t+.5,1);
      next.advanceTo(90);
      assert.ok(next.result.distance>neutral.result.distance,weather);
      const review=decisiveMoment(neutral.result,{cruise});
      assert.equal(review.manual,false);
      assert.notEqual(review.tone,'good');
      const played=decisiveMoment(next.result,{cruise});
      assert.equal(played.manual,true);
      assert.ok(played.from>=0 && played.from<played.t);
      assert.doesNotMatch(momentLines(played,'touch').aria,/[↑↓]/);
    }
  }
});

test('同じ時刻の高度を比較し、入力のある失速を優先する。短い記録や別部門では出さない',()=>{
  const samples=[0,1,2,3].map(t=>({t,height:10-t,bottomHeight:9-t,distance:10*t,tailDistance:10*t-3}));
  const run={samples,distance:21,duration:3};
  const last={cm:4300,points:[[0,10],[2,9.5],[3,8]]};
  const gap=decisiveMoment(run,{last});
  assert.equal(gap.kind,'gap');
  assert.equal(gap.distance,17);
  assert.equal(gap.compare.diff,1.5);
  const stall=decisiveMoment({...run,samples:samples.map(s=>({...s,stallExcess:.1})),inputs:[{start:.4,end:1.4,direction:1}]},{last});
  assert.equal(stall.kind,'stall');
  assert.match(momentLines(stall,'tilt').aria,/傾き/);
  assert.equal(decisiveMoment({...run,duration:.6}),null);
  assert.equal(decisiveMoment({...run,aircraftId:'ren'}),null);
});

test('注目場面があっても失速時の操縦と無操作時の設計助言が分析と読み上げに残る', async()=>{
  const {replayFeedback,replayNote}=await import('../src/presentation/replay-note.js');
  const lines={description:'急降下',advice:'次は機首上げ',context:'45 m地点。急降下'};
  for(const [score,expected] of [
    [{controlTip:true,note:'失速　↓を早めに離そう',skills:{debrief:'無操作'}},'指を早めに離そう'],
    [{trial:{fix:'再設計で尾翼を 0.25° に合わせよう'},skills:{manual:false}},'再設計で尾翼を'],
  ]) {
    const text=replayNote(score,'touch');
    const feedback=replayFeedback(lines,text);
    assert.ok(feedback.text.includes(expected)&&feedback.aria.includes(expected));
    assert.ok(feedback.text.includes('急降下'));
  }
});
