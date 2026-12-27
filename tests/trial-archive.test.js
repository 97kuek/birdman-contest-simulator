import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FlightSession} from '../src/application/flight-session.js';
import {raceSplits} from '../src/application/race-splits.js';
import {packTrial} from '../src/application/trial-ghost.js';
import {leaderboard, rankingRules} from '../src/application/competition.js';
import {trialReview, trialChart} from '../src/application/trial-review.js';
import {poseAt} from '../src/domain/flight.js';
import {timeTrialRace, trialFor, trialClock, landingSeconds} from '../src/domain/time-trial.js';
import {showRecordBoard} from '../src/presentation/record-board.js';
import {replayClock} from '../src/presentation/replay.js';
import {momentLines, replayFeedback} from '../src/presentation/replay-note.js';
import {createRenAircraft} from '../src/rendering/aircraft/ren.js';
import {modelHull} from '../src/rendering/collision-hull.js';

const weather='day-easy', course=trialFor(weather);

test('聯のコース逸脱は空中で、往路の早期着水は湖面で終わり、失敗場面を巻き戻せる',()=>{
  const session=new FlightSession(modelHull(createRenAircraft()),weather,()=>0,null,'ren');
  for(const dive of [false,true]) {
    const attempt=session.startAttempt({ringCourse:true,courseId:course.id});
    const edge=session.launch.duration;
    attempt.advance(edge+16,0,0,203);
    attempt.advance(edge+120,dive?-1:0,0,203);
    const run=attempt.trialRun(), last=run.samples.at(-1);
    const review=trialReview(run), {moment}=review;
    assert.equal(last.courseTime,null);
    assert.equal(Boolean(run.airborneEnd),!dive);
    assert.equal(last.courseMiss,dive ? null : 'コースを外れました');
    assert.equal(moment.description,dive ? '往路 途中' : '旋回 失格');
    assert.match(review.advice,dive ? /往路で着水/ : /コース外/);
    assert.equal(moment.t,run.duration);
    assert.equal(moment.from,run.duration-6);
    assert.equal(trialChart(run,review).current.points.at(-1)[0],moment.t);
    const before=poseAt(run,moment.from);
    assert.equal(before.courseLeg,1);
    assert.ok(before.bottomHeight>0);
    assert.equal(poseAt(run,moment.t),last);
    assert.equal(replayClock(last.splits,moment.t),'計時 '+trialClock(last).toFixed(1)+' 秒');
  }
});

// Cross each marker halfway between two samples, so the replay must use
// the actual crossing time rather than the end of the frame.
function crossings(miss) {
  const race=timeTrialRace(course);
  const {line,buoy,halfWidth}=course;
  const samples=[];
  function pass(t,forward,right,step) {
    if(race.finished)return;
    for(const i of [-1,1]) {
      const sample={t:t+i,forward:forward+i*step,right,height:6,pitch:0,bank:0,heading:step<0?Math.PI:0};
      const prev=samples.at(-1);
      if(prev)race.step(prev,sample,prev.t,sample.t);
      samples.push({...sample,...race.snapshot()});
    }
  }
  pass(10,line,miss==='離台'?halfWidth+1:-10,8);
  pass(35,buoy,miss==='往路'?0:-50,8);
  pass(55,buoy,miss==='旋回'?-50:50,-8);
  pass(80,line,miss==='復路'?halfWidth+1:40,-8);
  if(miss==='着水')pass(80+landingSeconds,0,40,-5);
  race.land();
  Object.assign(samples.at(-1),race.snapshot());
  return {samples,duration:samples.at(-1).t};
}

test('計時線・旋回ブイ・復路・着水の失格は該当区間だけに表示し、無効な通過で時計を進めない',t=>{
  const elements={};
  const previous=globalThis.document;
  globalThis.document={getElementById:id=>elements[id]??={dataset:{}}};
  t.after(()=>{if(previous)globalThis.document=previous;else delete globalThis.document;});
  for(const [title,reason,leg,completed,clock] of [
    ['離台','青い旗の間を通ろう',0,[],'離台後 11.0 秒'],
    ['往路','旋回ブイに接触',1,[],'計時 26.0 秒'],
    ['旋回','ブイの反対側から戻ろう',1,['25.0 秒'],'計時 46.0 秒'],
    ['復路','青い旗の間を通ろう',2,['25.0 秒','20.0 秒'],'計時 71.0 秒'],
    ['着水','着水時間を超えました',3,['25.0 秒','20.0 秒','25.0 秒'],'青旗 70.00 秒'],
  ]) {
    const run=crossings(title), last=run.samples.at(-1);
    const {sections,moment,highlight,advice}=trialReview(run,{score:85,turnAt:30,splits:[0,55,85]});
    assert.equal(last.courseTime,null);
    assert.equal(last.courseMiss,reason);
    assert.equal(last.courseLeg,leg);
    assert.deepEqual(last.splits.map(s=>s.score),[0,45,70].slice(0,leg));
    assert.equal(replayClock(last.splits,run.duration),clock);
    assert.deepEqual(sections.map(s=>s.label),[...completed,'失格']);
    assert.equal(moment.title,title);
    assert.equal(moment.from,run.duration-6);
    assert.equal(highlight,'');
    const tip=title==='離台'?'青旗まで左にあと 1 m':title==='復路'?'青旗まで右にあと 1 m':reason;
    assert.equal(replayFeedback(momentLines(moment)).text,tip);
    showRecordBoard({kind:'miss',replayAvailable:true,frame:{course,side:last.courseMiss,advice}});
    assert.equal(elements['result-value'].textContent,'失格');
    assert.equal(elements['record-detail'].textContent,tip);
    assert.equal(elements['result-replay'].hidden,false);
    assert.equal(elements['share-result'].hidden,true);
  }
});

test('青旗の外れ幅はフレーム終端でなく通過面の瞬間を使う',()=>{
  const race=timeTrialRace(course);
  race.step({forward:course.line-1,right:-139},{forward:course.line+1,right:-142},0,1);
  const last=race.snapshot();
  assert.equal(last.gateCorrection,.5);
  assert.equal(trialReview({samples:[last],duration:1}).advice,'青旗まで右にあと 0.5 m');
});

test('v4の自己ベスト・順位・ゴーストを残したまま新ルールの記録を保存し、再読込できる',()=>{
  const {samples}=crossings(), finish=samples.at(-1);
  assert.equal(finish.courseTime,70);
  for(const aircraftId of ['ren','nagoya']) {
    const category={aircraftId,weather,courseId:course.id};
    const legacy=[
      ['birdman.trial-v4.'+aircraftId+'.tt200.day-easy',JSON.stringify([{cs:7000,angle:0,time:123456}])],
      ['birdman.ghost.trial-v4.'+aircraftId+'.day-easy.tt200',JSON.stringify({
        score:70,turnAt:25,splits:[0,45,70],trace:packTrial(samples,10,70),
      })],
    ];
    const values=new Map(legacy);
    const storage=()=>({getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)});
    assert.notEqual(rankingRules(category).version,'trial-v4');
    const next=raceSplits(storage);
    assert.equal(next.load(category),undefined);
    assert.equal(next.hasGhost,false);
    assert.deepEqual(leaderboard(storage).read(category),[]);
    next.save(finish,samples);
    leaderboard(storage).add(category,finish.courseTime,0);
    for(const [key,value] of legacy)assert.equal(values.get(key),value);
    const reopened=raceSplits(storage);
    assert.equal(reopened.load(category),70);
    assert.deepEqual(reopened.previous.splits,[0,45,70]);
    assert.equal(reopened.ghostAt(0).forward,course.line);
    assert.equal(reopened.ghostAt(25).forward,course.buoy);
    assert.deepEqual(leaderboard(storage).read(category).map(row=>row.cs),[7000]);
  }
});
