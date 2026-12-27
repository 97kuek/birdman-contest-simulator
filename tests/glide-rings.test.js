import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courseForecast } from '../src/application/forecast.js';
import { FlightSession } from '../src/application/flight-session.js';
import { ringOutcome, glideRings, ringJudge, ringsForWeather, courseWinds, drawCourseWind } from '../src/domain/glide-rings.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { modelHull } from '../src/rendering/collision-hull.js';

test('輪くぐりは機体変更と再挑戦で予報を保ち、対戦では各人に同じ風を使う', () => {
  let draws=0;
  const {forecast,wind}=courseForecast(()=>{ draws++; return 0; });
  const mode='rain-normal', match={};
  const initial=forecast(mode);
  assert.equal(wind(mode),courseWinds.normal[initial-1]);
  assert.equal(forecast(mode),initial);
  assert.equal(draws,1);
  const first=wind(mode,match);
  assert.equal(wind(mode,match),first);
  assert.equal(draws,2);
  assert.notEqual(wind(mode,{}),first);
  assert.equal(forecast(mode),initial);
  assert.notEqual(forecast(mode,true),initial);
  assert.equal(wind('rain-hard'),courseWinds.hard[forecast('rain-hard')-1]);
  assert.equal(draws,5);
});

const gate = { forward:65, height:6, right:0, width:30,yaw:0 };
function sample(forward, changes={}) {
  return {t:forward/10, forward, height:6, right:0, heading:0, pitch:0, bank:0, groundSpeed:10,
    wing:{leftTip:0,rightTip:0,leftTwist:0,rightTwist:0}, ...changes};
}

test('同じ機体・天気・発進方向でも種目ごとに前回の記録を保持し、飛行物理は変えない', () => {
  const session = new FlightSession(modelHull(createAircraft()),'day-easy');
  const fly = () => session.startAttempt().advance(100,0,0,0).run;
  const distance = fly();
  session.select('day-easy',0,'rings');
  assert.equal(session.latest,undefined);
  const rings = fly();
  assert.equal(rings.distance,distance.distance);
  session.select('day-easy',0,'distance');
  assert.equal(session.latest.run,distance);
  session.select('day-easy',0,'rings');
  assert.equal(session.latest.run,rings);
});

test('風は難易度ごとの候補から連続重複を避けて引く',()=>{
  for (const [level, winds] of Object.entries(courseWinds)) {
    for (const previous of winds) {
      for (const value of [0,.5,.99999]) {
        const wind = drawCourseWind('day-'+level,previous,()=>value);
        assert.ok(winds.includes(wind));
        assert.notEqual(wind,previous);
      }
    }
  }
});

test('傾いた翼が外れても胴体が入れば通過。円の内側全体で判定',()=>{
  const judge = changes=>ringJudge([gate]).advance([sample(64,changes),sample(67,changes)])[0];
  assert.equal(judge({right:14.9,bank:.45}).pass,true);
  assert.equal(judge({right:14.9,height:9}).reason,'right');
  assert.equal(judge({height:9.5}).pass,true);
  assert.equal(judge({height:21.25}).error,.25);
  assert.equal(judge({height:-10}).reason,'low');
  assert.equal(judge({}).accuracy,20);
  assert.ok(judge({right:10}).accuracy<judge({right:5}).accuracy);
});

test('輪の斜面で交点を補間。ミス後も採点し、低空距離と得点を分離',()=>{
  const judge=ringJudge([{...gate,yaw:Math.PI/6},{...gate,forward:90}]);
  const samples=[sample(50,{right:6,height:22}),sample(70,{right:6,height:22}),sample(90,{pathLength:90})];
  const [miss,hit]=judge.advance(samples);
  assert.equal(miss.reason,'high');
  assert.ok(Math.abs(miss.t-(65-6*Math.tan(Math.PI/6))/10)<1e-7);
  assert.equal(hit.pass,true);
  for (let z=91;z<=150;z++) samples.push(sample(z,{bottomHeight:z<=100?1.1:.9,pathLength:z}));
  assert.equal(judge.advance(samples).length,2);
  assert.equal(judge.score().points,120);
  assert.equal(judge.score().skim,40);
  assert.equal(judge.advance(samples).length,2);
});

for (const [id, create] of [['ryukai',createAircraft],['qx25',createQx25Aircraft]]) {
  test(id+' 初級は上下操縦のみで全通過でき、外しても次の輪と着水距離を独立判定する',()=>{
    const hull = modelHull(create());
    for (const g of glideRings) assert.ok(g.width >= 1.05*(hull.wingTips.right[2]-hull.wingTips.left[2]));
    function fly(press, measure, offset=0) {
      const session = new FlightSession(hull,'day-easy',()=>0,null,id);
      session.prepareAttempt(offset);
      const attempt = session.startAttempt();
      const judge = ringJudge();
      const steer = (t,input) => {
        const frame = attempt.advance(session.launch.duration + t,input,0,0);
        if (measure) judge.advance(attempt.samples);
        return frame;
      };
      steer(9,0);
      steer(9.5,press ? -1 : 0);
      const {run} = steer(90,0);
      const review = ringJudge().advance(run.samples);
      if (measure) assert.deepEqual(judge.splits, review);
      return {distance:run.distance, passes:review.map(s=>s.pass), duration:run.duration};
    }
    const idle = fly(false,true);
    assert.equal(idle.passes.length,3);
    const played = fly(true,true);
    assert.deepEqual(played.passes,[true,true,true]);
    assert.ok(played.distance>glideRings.at(-1).forward);
    assert.deepEqual(played,fly(true,false));
    assert.deepEqual(idle,fly(false,false));
    for (const offset of courseWinds.easy) assert.deepEqual(fly(true,true,offset).passes,[true,true,true],id+' easy '+offset);
  });
}

test('難易度で輪を切り替える。初級の配置は固定し、輪の下端は水上に保つ',()=>{
  assert.equal(ringsForWeather('day-easy'),glideRings);
  for (const level of ['normal','hard']) {
    const course = ringsForWeather('day-'+level);
    assert.equal(course.length,level==="hard"?5:4);
    assert.notDeepEqual(course,glideRings);
    for (const [i,g] of course.entries()) {
      assert.ok(g.width >= 26 && g.width <= 28);
      assert.ok(g.height > .47);
      assert.ok(g.forward - (course[i-1]?.forward ?? 0) >= 30);
    }
  }
});

for (const [id,create] of [['ryukai',createAircraft],['qx25',createQx25Aircraft]]) {
  test(id+' 中級・上級は無操作や直進では全通過できず、旋回と高度調整で全通過できる',()=>{
    const hull = modelHull(create());
    for (const level of ['normal','hard']) {
      const weather = 'day-'+level;
      const course = ringsForWeather(weather);
      const fly = (direction, controls, offset=0) => {
        const session = new FlightSession(hull,weather,()=>0,null,id);
        session.select(weather,direction);
        session.prepareAttempt(offset);
        const attempt = session.startAttempt();
        const steer = (t,pitch,turn=0)=>attempt.advance(session.launch.duration+t,pitch,turn,0);
        let t = 0;
        // Steer from the distance to the marker, not a pre-recorded trajectory.
        for (const [i,remaining,hold,command,turn] of controls) {
          while (attempt.samples.at(-1).forward < course[i].forward-remaining) {
            t+=.05;
            assert.ok(t<35);
            if (steer(t,0).phase==='touchdown') return [];
          }
          t+=hold;
          steer(t,command,turn);
        }
        const {run} = steer(90,0);
        if (!offset) assert.ok(run.distance>course.at(-1).forward);
        return ringJudge(course).advance(run.samples).map(split=>split.pass);
      };
      const all = course.map(()=>true);
      const controls = level === 'normal'
        ? [[1,25,.75,-1],[2,47,2.04,0,1],[2,-2,.55,1]]
        : [[0,40,1.4,0,-1],[0,18,.8,-1],[1,26,3.35,0,1],[2,29,.8,1],[3,-1,.55,-1]];
      for (const offset of courseWinds[level]) {
        assert.notDeepEqual(fly(0,[],offset),all,id+' idle '+level+' '+offset);
        assert.notDeepEqual(fly(0,controls.filter(step=>!step[4]),offset),all,id+' straight '+level+' '+offset);
        const passes = [1,1.23,1.45,.8].some(left => [1,1.2,1.45,.8,.55,1.7].some(factor =>
          fly(0,controls.map(([i,r,h,p,c])=>[i,r,c===1?h*factor:c===-1?h*left:h,p,c]),offset).filter(Boolean).length === course.length));
        assert.ok(passes,id+' '+level+' wind '+offset);
      }
      if (level==='hard') assert.notDeepEqual(fly(0,controls.filter(step=>step[4]!==1)),all);
    }
  });
}

test('全通過と満点を区別し、最後の輪の交点からの伸びは点に入れない',()=>{
  assert.deepEqual(ringOutcome({passed:3,total:3,points:350}),{complete:true,perfect:false});
  const judge=ringJudge([gate]);
  const end=sample(129);
  judge.advance([sample(63),sample(69),end]);
  assert.equal(judge.stretch(end),64);
  assert.equal(judge.stretch(sample(50)),0);
  assert.equal(judge.score().points,120);
  assert.equal(ringOutcome(judge.score()).perfect,true);
});
