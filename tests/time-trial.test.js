import {poseAt} from '../src/domain/flight.js';
import {trialReview} from '../src/application/trial-review.js';
import {sprintBudget, strokeDemand, recoverSprint} from '../src/domain/ren-practice.js';
import { wingShot, spinCue } from '../src/application/launch-sequence.js';
import { createCockpitDisplay } from '../src/rendering/aircraft/display.js';
import {modelHull} from '../src/rendering/collision-hull.js';
import {createRenAircraft} from '../src/rendering/aircraft/ren.js';
import {createShoreline} from '../src/domain/shoreline.js';
import {PLATFORM_YAW} from '../src/domain/lake-waves.js';
import {createPlatform} from '../src/rendering/platform.js';
import {readModel} from '../analysis/model-fixture.js';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timeTrialRace,trialClock,trialNavigation} from '../src/domain/time-trial.js';
import {createTrialBuoys} from '../src/rendering/trial-buoys.js';
import {FlightSession} from '../src/application/flight-session.js';

const pass=(race,a,b,right,t)=>race.step({forward:a,right},{forward:b,right},t,t+1);
test('助走と計時線までの飛行を除外。左右どちらから回っても実時間で判定する',()=>{
  for(const side of [-1,1]) {
    const race=timeTrialRace();
    pass(race,149,151,20,21);
    const early=race.snapshot();
    assert.equal(trialClock({...early,t:30}),8.5);
    pass(race,646,656,side*40,92);
    assert.equal(trialNavigation({...race.snapshot(),forward:655,right:40*side}).turn,-side);
    pass(race,651,649,-side*50,124);
    pass(race,151,147,0,199);
    assert.equal(race.snapshot().courseTime,null);
    assert.equal(trialClock({...race.snapshot(),t:201}),177.75);
    race.land();
    assert.equal(race.snapshot().courseTime,177.75);
    assert.equal(early.splits.length,1);
  }
});
test('ショートカット、同じ側からの復帰、旗の外は完走にしない',()=>{
  const race=timeTrialRace();
  pass(race,149,151,0,18);
  pass(race,640,140,0,90);
  assert.equal(race.finished,false);
  pass(race,649,651,40,102);
  pass(race,651,649,40,119);
  assert.ok(race.snapshot().courseMiss);
  assert.equal(race.snapshot().courseTime,null);
  const outside=timeTrialRace();
  pass(outside,149,151,160,12);
  assert.ok(outside.snapshot().courseMiss);
});
test('風で旗が動いても計測面は固定し、視差効果を減らす設定では布も止める',async()=>{
  const marks=createTrialBuoys(await readModel('trial-marks.glb.gz'));
  marks.update(0,0,true,'tt');
  assert.deepEqual(marks.group.children.map(m=>-m.position.z),[150,150,650]);
  const [left,right,pole]=marks.group.children;
  assert.equal(left.geometry,right.geometry);
  for(const mark of [left,pole]){
    assert.ok(mark.geometry.attributes.color);
    mark.geometry.computeBoundingBox();
    assert.ok(mark.geometry.boundingBox.max.y>10);
  }
  const points=pole.children[0].geometry.attributes.position;
  const still=points.array.slice();
  marks.update(1,3,true,'tt');
  assert.deepEqual(points.array,still);
  marks.update(1,3,false,'tt200','day-easy',2);
  assert.notDeepEqual(points.array,still);
  assert.deepEqual(marks.group.children.map(m=>-m.position.z),[65,65,265]);
  marks.update(null,2,false,'tt');
  assert.equal(marks.group.visible,false);
});
test('聯の機体・プラットホーム・湖岸を含め、巡航・旋回・着水操作で完走できる',async()=>{
  const hull=modelHull(createRenAircraft());
  const shore=createShoreline(JSON.parse(readFileSync('assets/terrain/flight-shore.json')),PLATFORM_YAW);
  const platform=createPlatform({shoreDistance:168},await readModel('biwa-platform.glb.gz'));
  const session=new FlightSession(hull,'day-easy',()=>0,shore,'ren',platform.userData.contact(hull));
  session.select('day-easy',-5);
  session.prepareAttempt(0);
  const run=session.startAttempt({ringCourse:true,courseId:'tt',keepHistory:false});
  const rad=Math.PI/180;
  let cmd=0,pitch=0;
  // Test-only rudder inputs. The player retains full manual control in the game.
  for(let i=1;i<960;i++) {
    const frame=run.advance(i*.25,pitch,cmd,203);
    const s=frame.sample??frame.run.samples.at(-1);
    if(s?.courseLeg===3)pitch=-1;
    assert.ok(!s?.courseMiss,s?.courseMiss+' '+s?.right+' '+s?.forward);
    if (s?.courseLeg==null) continue;
    if(s.courseTime!=null){
      assert.ok(s.courseTime>160 && s.courseTime<200);
      const record=run.trialRun();
      const length=record.samples.length;
      const halfway=poseAt(record,record.duration/2);
      assert.equal(halfway.courseId,'tt');
      assert.ok(Number.isFinite(halfway.reserve+halfway.watts));
      assert.ok(Math.abs(halfway.effort-203)<.01);
      const watts=record.samples.slice(100,200).map(s=>s.watts);
      assert.ok(Math.max(...watts)-Math.min(...watts)>20);
      assert.equal(trialReview(record).sections.length,3);
      assert.equal(frame.phase,'touchdown');
      assert.ok(s.forward<150);
      assert.equal(record.samples.length,length);
      return;
    }
    const {forward:f,right:x,track,bank,courseLeg:leg}=s;
    const goal=leg<2 ? (f<642 && !s.turnSide ? Math.atan2(-62-x,Math.max(65,650-f))/rad : 179)
      : 180-Math.atan2(45-x,Math.max(80,f-150))/rad;
    const targetBank=Math.max(-6,Math.min(6,(goal-track/rad)*.22));
    cmd=Math.round(Math.max(-1,Math.min(1,(targetBank-bank/rad)*.3)));
  }
  assert.fail('未完走');
});


test('左右の翼持ちをそれぞれの応答まで映し、ペラ始動前に操縦席に戻す',()=>{
  assert.equal(wingShot(1.9,'ren').wing,'left');
  assert.equal(wingShot(2.1,'ren').wing,'right');
  assert.ok(wingShot(3.4,'ren').answer>=0);
  assert.equal(wingShot(spinCue,'ren'),null);
  assert.equal(wingShot(3.4,'ryukai'),null);
});

test('聯の計器は滑空機と同じ風・速さ・高さに、地図を表示。ワット数やスタミナを重ねない',t=>{
  const labels=[];
  const ctx=new Proxy({fillText:value=>labels.push(value),createLinearGradient:()=>({addColorStop(){}})},
    {get:(target,key)=>target[key]??(()=>{})});
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{delete globalThis.document;});
  const aircraft=createRenAircraft();
  const display=createCockpitDisplay(aircraft,{aircraftId:'ren',describe(){},courseSelected:()=>'tt'});
  display.update({distance:739,speed:7.2,bottomHeight:3.1,forward:185,right:0,track:0,t:24,watts:203,crosswind:0,headwind:1});
  aircraft.getObjectByName('cockpit-screen').onBeforeRender();
  assert.ok(!labels.includes('739 m'));
  assert.match(labels.join(),/向かい風.*速さ m\/s,7.2,高さ m/);
  assert.doesNotMatch(labels.join(),/余力|スタミナ| W|rpm/);
});

import {trialEvents} from '../src/application/trial-events.js';
import {trialSounds} from '../src/presentation/menu-cues.js';
import {menuEffects} from '../src/presentation/sound-assets.js';

test('踏力はクランク半回転ごとに変化し、休息時だけ速く回復する',()=>{
  const low=strokeDemand(203,0,72),high=strokeDemand(203,Math.PI/2,72);
  assert.ok(low<203 && high>203);
  assert.equal(low,strokeDemand(203,Math.PI,72));
  assert.ok(Math.abs((low+high)/2-203)<.01);
  assert.ok(strokeDemand(203,0,58)<low);
  const pace={critical:210};
  assert.equal(recoverSprint(110,0,10,pace),800);
  assert.equal(recoverSprint(110,sprintBudget,10,pace),sprintBudget);
  assert.equal(recoverSprint(390,100,1,pace),0);
});

test('左右の旋回と区間通過に合わせて合図を一度ずつ鳴らす',()=>{
  for(const side of [-1,1]) {
    const race=timeTrialRace(), next=trialEvents();
    let t=10;
    const cue=(forward,right=side*82,track=race.snapshot().courseLeg===2 ? -side*Math.PI : 0)=>{
      const sample={...race.snapshot(),forward,right,track,t:t+=3};
      const event=next(sample,trialNavigation(sample),()=>null);
      if(event) {
        assert.ok(trialSounds[event.cue]?.length);
        for(const [sound] of trialSounds[event.cue])assert.ok(menuEffects.includes(sound));
        if(event.pan)assert.equal(Math.sign(event.pan),-side);
      }
      return event?.cue;
    };
    assert.equal(cue(120),'ready');
    pass(race,149,151,side*20,20);
    assert.equal(cue(151),'start');
    assert.equal(cue(251),'split');
    assert.equal(cue(251),undefined);
    assert.equal(cue(560),'split');
    assert.equal(cue(600),'prepare');
    pass(race,649,651,side*82,90);
    assert.equal(cue(651),'turn');
    assert.equal(cue(670,side*82,side*.4),undefined);
    assert.equal(cue(730,0,-side*Math.PI/2),'half');
    assert.equal(cue(700,-side*82,-side*Math.PI),'level');
    pass(race,651,649,-side*82,126);
    assert.equal(cue(649),'return');
    assert.equal(cue(240),'split');
    assert.equal(cue(199),'last');
    pass(race,151,149,0,198);
    assert.equal(cue(149),'land');
    race.land();
    assert.equal(cue(149),'finish');
    assert.equal(cue(149),undefined);
    assert.equal(race.snapshot().turnAt,70);
    assert.equal(race.snapshot().splits[1].score,106);
  }
});

test('旗の間を通れるときは余計な誘導を出さず、復路は機体から見た向きを示す',()=>{
  assert.equal(trialNavigation({courseLeg:0,forward:40,right:-15,track:-.15}).turn,0);
  assert.equal(trialNavigation({courseLeg:2,forward:425,right:165,track:Math.PI}).turn,1);
  const arc={courseLeg:1,turnSide:-1,forward:730,track:Math.PI};
  assert.equal(trialNavigation({...arc,right:-65}).exit,false);
  assert.equal(trialNavigation({...arc,right:65}).exit,true);
  assert.equal(trialNavigation({...arc,right:65,track:Math.PI+.7}).turn,-1);
});

import { raceSplits } from '../src/application/race-splits.js';
import { createTrialGhost } from '../src/rendering/trial-ghost.js';

test('自己ベスト機は青旗から同期し、別天候・コース・ゴール後は表示しない',()=>{
  const data=new Map();
  const storage=()=>({getItem:k=>data.get(k), setItem:(k,v)=>data.set(k,v)});
  const category={weather:'day-easy',courseId:'tt200'};
  const best=raceSplits(storage);
  best.load(category);
  assert.equal(best.hasGhost,false);
  assert.equal(best.ghostAt(0),undefined);
  const samples=Array.from({length:101},(_,i)=>({t:i/20,right:0,height:7,forward:55+i/2,
    heading:i<43?3.13:-3.13,pitch:0,bank:0}));
  const end={...category,splits:[{score:0,elapsed:1},{score:2},{score:3.93}],courseTime:3.93,turnAt:1};
  best.save(end,samples);
  best.save({...end,courseTime:5},[]);
  const replay=raceSplits(storage);
  replay.load(category);
  assert.equal(replay.hasGhost,true);
  assert.equal(replay.ghostAt(0).forward,65);
  assert.ok(Math.abs(replay.ghostAt(1.1).heading)>3);
  assert.equal(replay.ghostAt(3.93),undefined);
  const ghost=createTrialGhost(createRenAircraft());
  assert.match(ghost.mesh.material.vertexShader,/include <logdepthbuf_vertex>/);
  assert.match(ghost.mesh.material.fragmentShader,/include <logdepthbuf_fragment>/);
  const player={right:0,height:7,forward:65};
  replay.save({...end,courseTime:3},samples);
  assert.equal(replay.ghostAt(3.4).forward,99);
  ghost.update(player,replay.ghostAt(.1));
  assert.equal(ghost.mesh.visible,true);
  const near=ghost.mesh.material.uniforms.visibility.value;
  ghost.update(player,replay.ghostAt(.1),true);
  assert.ok(ghost.mesh.material.uniforms.visibility.value>near);
  ghost.update(player,undefined);
  assert.equal(ghost.mesh.visible,false);
  ghost.update(player,replay.ghostAt(3));
  assert.equal(ghost.mesh.visible,true);
  assert.equal(ghost.mesh.position.z,-95);
  for (const change of [{weather:'night-easy'},{courseId:'tt'}]) {
    replay.load({...category,...change});
    assert.equal(replay.hasGhost,false);
    assert.equal(replay.ghostAt(1),undefined);
  }
});

test('復路の青旗は仮タイム。着水期限超過・大幅な逸脱は着水しても失格',()=>{
  const race=timeTrialRace();
  pass(race,149,151,30,10);
  pass(race,649,651,60,90);
  pass(race,651,649,-60,130);
  pass(race,151,149,-40,200);
  assert.ok(!race.finished && race.landing);
  pass(race,120,110,-42,218);
  race.land();
  assert.ok(race.finished && race.snapshot().courseMiss);
  assert.equal(race.snapshot().courseTime,null);
  for(const [forward,right] of [[300,231],[400,-231],[881,0]]) {
    const lost=timeTrialRace();
    pass(lost,149,151,0,10);
    pass(lost,forward-1,forward,right,55);
    assert.ok(lost.snapshot().courseMiss);
    assert.equal(lost.snapshot().courseTime,null);
  }
});

test('予回転と助走の出力を離台に引き継ぎ、飛行用スタミナは満タンで渡す',()=>{
  const session=new FlightSession(modelHull(createRenAircraft()),'day-easy',()=>0,null,'ren');
  session.prepareAttempt(0);
  const held=session.onDeckAt(5,true);
  assert.equal(held.watts,300);
  const run=session.startAttempt({ringCourse:true,courseId:'tt200',keepHistory:false});
  const edge=session.launch.duration;
  const last=run.advance(edge-.01,0,0,203).sample;
  assert.ok(last.watts>385 && last.reserve<held.reserve);
  const first=run.advance(edge,0,0,203).sample;
  assert.ok(first.watts>385);
  assert.equal(first.reserve,sprintBudget);
  assert.ok(first.crankAngle>last.crankAngle && first.propellerAngle>last.propellerAngle);
  const cruise=run.advance(edge+3,0,0,203).sample;
  assert.ok(Math.abs(cruise.effort-203)<1);
});

test('加速を押し続けても限界でいったん休脚し、回復するまで出力が戻らない',()=>{
  const hull=modelHull(createRenAircraft());
  const session=new FlightSession(hull,'day-hard',()=>0,null,'ren');
  session.prepareAttempt(0);
  const run=session.startAttempt({ringCourse:true,courseId:'tt',keepHistory:false});
  let coast=0;
  for(let i=1;i<230;i++) {
    const {sample:s}=run.advance(i/4,0,0,390);
    if(s?.recovering){
      assert.equal(s.effort,0);
      if(s.watts<1)coast++;
    } else if(coast) {
      assert.ok(coast>=20);
      assert.ok(s.reserve>.19*sprintBudget);
      return;
    }
  }
  assert.fail('休脚後の回復なし');
});

test('ボートマンは対地進路から旗の通過位置を読み、復路の左右と修正済みの傾きを区別する',()=>{
  for (const side of [-1,1]) {
    const next=trialEvents();
    const call=(t,right,track,bank=0,forward=310)=>{
      const s={courseId:'tt',courseLeg:2,splits:[{},{score:80}],t,forward,right,track,bank,turnSide:side};
      return next(s,trialNavigation(s),()=>null);
    };
    const straight=side*Math.PI;
    assert.equal(call(120,side*144,straight).cue,'return');
    assert.equal(call(123,side*144,straight,0,360).title,side>0?'右へ少し':'左へ少し');
    assert.equal(call(127,side*144,straight,side*.1,270)?.pan??0,0);
    assert.equal(call(129,side*144,straight+side*.35,side*.1,250).cue,'level');
    assert.equal(call(132,side*144,straight+side*.43,0,235)?.pan??0,0);
    assert.equal(call(136,side*144,straight,0,183).title,side>0?'右へ！ 青旗の内側に':'左へ！ 青旗の内側に');
  }
});
