import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlightSession } from '../src/application/flight-session.js';
import { glideRings, ringJudge, ringsForWeather, ringAlignment, ringSightPoints } from '../src/domain/glide-rings.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const tips = {left:[0,0,-12,1,0,0], right:[0,0,12,1,0,0]};
const gate = { forward:65, height:6, right:0, width:48, opening:6 };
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

test('斜めの進入は両翼が抜けるまで未確定。通過後に同じサンプルを再評価しても一度だけ', () => {
  const judge = ringJudge(tips,[gate]);
  const samples = [60,64,65,66].map(f=>sample(f,{heading:.2}));
  assert.equal(judge.advance(samples).length,0);
  samples.push(sample(70,{heading:.2}));
  const [split] = judge.advance(samples);
  assert.equal(split.pass,true);
  assert.ok(Math.abs(split.t-(65+12*Math.sin(.2))/10)<1e-8);
  assert.equal(judge.advance(samples).length,1);
});

test('フレーム間の交点を取り、中心だけが入った飛行や翼端が輪にかかる飛行は数えない',()=>{
  const judge = changes=>ringJudge(tips,[gate]).advance([sample(64,changes),sample(67,changes)])[0];
  assert.equal(judge({right:12}).pass,true);
  assert.equal(judge({right:12.01}).reason,'right');
  assert.equal(judge({bank:.25}).pass,false);
  assert.equal(judge({wing:{...sample(0).wing,leftTip:2.8}}).reason,'high');
  assert.equal(judge({height:2}).reason,'low');
  const [cross] = ringJudge(tips,[gate]).advance([sample(64,{height:2}),sample(66,{height:10})]);
  assert.equal(cross.pass,true);
  assert.equal(cross.t,6.5);
});

for (const [id, create] of [['ryukai',createAircraft],['qx25',createQx25Aircraft]]) {
  test(id+' 初級は上下操縦のみで全通過でき、外しても次の輪と着水距離を独立判定する',()=>{
    const hull = modelHull(create());
    for (const g of glideRings) assert.ok(g.width >= 1.7*(hull.wingTips.right[2]-hull.wingTips.left[2]));
    function fly(press, measure) {
      const session = new FlightSession(hull,'day-easy',()=>0,null,id);
      session.prepareAttempt(0);
      const attempt = session.startAttempt();
      const judge = ringJudge(hull.wingTips);
      const steer = (t,input) => {
        const frame = attempt.advance(session.launch.duration + t,input,0,0);
        if (measure) judge.advance(attempt.samples);
        return frame;
      };
      steer(9,0);
      steer(9.5,press ? -1 : 0);
      const {run} = steer(90,0);
      const review = ringJudge(hull.wingTips).advance(run.samples);
      if (measure) assert.deepEqual(judge.splits, review);
      return {distance:run.distance, passes:review.map(s=>s.pass), duration:run.duration};
    }
    const missed = fly(false,true);
    assert.deepEqual(missed.passes,[true,false,true]);
    const played = fly(true,true);
    assert.deepEqual(played.passes,[true,true,true]);
    assert.ok(played.distance>glideRings.at(-1).forward);
    assert.deepEqual(played,fly(true,false));
    assert.deepEqual(missed,fly(false,false));
  });
}

test('難易度で輪を切り替える。初級の配置は固定し、輪の下端は水上に保つ',()=>{
  assert.equal(ringsForWeather('day-easy'),glideRings);
  for (const level of ['normal','hard']) {
    const course = ringsForWeather('day-'+level);
    assert.equal(course.length,3);
    assert.notDeepEqual(course,glideRings);
    for (const [i,g] of course.entries()) {
      assert.ok(g.width >= 48);
      assert.ok(g.height - g.opening/2 > .47);
      assert.ok(g.forward - (course[i-1]?.forward ?? 0) >= 50);
    }
  }
});

test('操縦席の位置表示と判定は同じ翼端を使う',()=>{
  for (const bank of [0,.1,.35,-.35]) {
    const [a,b] = [64,66].map(f=>sample(f,{bank}));
    const points = ringAlignment(a,tips,gate);
    assert.equal(points.length,3);
    const [split] = ringJudge(tips,[gate]).advance([a,b]);
    assert.equal(points.every(({x,y})=>x*x+y*y<=1),split.pass);
  }
});

for (const [id,create] of [['ryukai',createAircraft],['qx25',createQx25Aircraft]]) {
  test(id+' 中級・上級は無操作や直進では全通過できず、旋回と高度調整で全通過できる',()=>{
    const hull = modelHull(create());
    for (const level of ['normal','hard']) {
      const weather = 'day-'+level;
      const course = ringsForWeather(weather);
      const fly = (direction, controls) => {
        const session = new FlightSession(hull,weather,()=>0,null,id);
        session.select(weather,direction);
        session.prepareAttempt(0);
        const attempt = session.startAttempt();
        const steer = (t,pitch,turn=0)=>attempt.advance(session.launch.duration+t,pitch,turn,0);
        let t = 0;
        // Steer from the distance to the marker, not a pre-recorded trajectory.
        for (const [i,remaining,hold,command,turn] of controls) {
          while (attempt.samples.at(-1).forward < course[i].forward-remaining) {
            t+=.05;
            assert.ok(t<35);
            assert.notEqual(steer(t,0).phase,'touchdown');
          }
          t+=hold;
          steer(t,command,turn);
        }
        const {run} = steer(90,0);
        assert.ok(run.distance>course.at(-1).forward);
        return ringJudge(hull.wingTips,course).advance(run.samples).map(split=>split.pass);
      };
      for (const heading of [-2,0,2]) assert.notDeepEqual(fly(heading,[]),[true,true,true]);
      const controls = level === 'normal'
        ? [[1,25,.75,-1],[2,72,1.65,0,1],[2,23,.55,1]]
        : [[0,53,1.4,0,-1],[0,31,.8,-1],[1,54,2.7,0,1],[1,22,.8,1],[2,21,.55,-1]];
      assert.deepEqual(fly(0,controls),[true,true,true]);
      assert.notDeepEqual(fly(0,controls.filter(step=>!step[4])),[true,true,true]);
      if (level==='hard') assert.notDeepEqual(fly(0,controls.filter(step=>step[4]!==1)),[true,true,true]);
    }
  });
}

test('斜めの輪の平面で左右の翼端を別々に判定し、進路表示と一致する',()=>{
  const angle = Math.PI/6;
  const tilted = {...gate,yaw:angle};
  const judge = ringJudge(tips,[tilted]);
  const samples = [54,65,71].map(f=>sample(f));
  assert.equal(judge.advance(samples).length,0);
  samples.push(sample(74));
  const [split] = judge.advance(samples);
  assert.equal(split.pass,true);
  assert.ok(Math.abs(split.t-(65+12*Math.tan(angle))/10)<1e-8);
  const start = sample(48,{right:10});
  const right = ringSightPoints(start,tips,tilted)[2];
  assert.ok(right.x>1);
  const [miss] = ringJudge(tips,[tilted]).advance([start,sample(74,{right:10})]);
  assert.equal(miss.reason,'right');
});
