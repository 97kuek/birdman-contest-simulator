import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlightSession } from '../src/application/flight-session.js';
import { glideRings, ringJudge, ringsForWeather, ringAlignment, courseWinds, drawCourseWind } from '../src/domain/glide-rings.js';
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

test('小さな輪でも翼端のかすりや突風によるわずかな上下のずれは許す',()=>{
  const g=glideRings[0];
  const judge = (x,h)=>ringJudge(tips,[g]).advance([64,66].map(f=>sample(f,{right:g.right+x,height:h})))[0];
  assert.ok(judge(10,g.height).pass);
  assert.equal(judge(13,g.height).part,'right');
  assert.ok(judge(0,11.9).pass);
  assert.equal(judge(0,12.1).reason,'high');
});

test('リプレイ用に翼端の超過量とその通過時刻をメートル・秒で残す',()=>{
  const wing = {leftTip:3.75,rightTip:0,leftTwist:0,rightTwist:0};
  const [miss] = ringJudge(tips,[gate]).advance([sample(60,{wing}),sample(70,{wing})]);
  assert.equal(miss.part,'left');
  assert.equal(miss.reason,'high');
  assert.ok(Math.abs(miss.error-.75)<1e-6);
  assert.equal(miss.time,6.5);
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
  assert.equal(judge({bank:.28}).pass,false);
  assert.equal(judge({wing:{...sample(0).wing,leftTip:3.1}}).reason,'high');
  assert.equal(judge({height:2}).reason,'low');
  const [cross] = ringJudge(tips,[gate]).advance([sample(64,{height:2}),sample(66,{height:10})]);
  assert.equal(cross.pass,true);
  assert.equal(cross.t,6.5);
});

for (const [id, create] of [['ryukai',createAircraft],['qx25',createQx25Aircraft]]) {
  test(id+' 初級は上下操縦のみで全通過でき、外しても次の輪と着水距離を独立判定する',()=>{
    const hull = modelHull(create());
    for (const g of glideRings) assert.ok(g.width >= 1.35*(hull.wingTips.right[2]-hull.wingTips.left[2]));
    function fly(press, measure, offset=0) {
      const session = new FlightSession(hull,'day-easy',()=>0,null,id);
      session.prepareAttempt(offset);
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
    for (const offset of courseWinds.easy) assert.deepEqual(fly(true,true,offset).passes,[true,true,true],id+' easy '+offset);
  });
}

test('難易度で輪を切り替える。初級の配置は固定し、輪の下端は水上に保つ',()=>{
  assert.equal(ringsForWeather('day-easy'),glideRings);
  for (const level of ['normal','hard']) {
    const course = ringsForWeather('day-'+level);
    assert.equal(course.length,3);
    assert.notDeepEqual(course,glideRings);
    for (const [i,g] of course.entries()) {
      assert.ok(g.width >= 32 && g.width <= 34);
      assert.ok(g.height - g.opening/2 > .47);
      assert.ok(g.forward - (course[i-1]?.forward ?? 0) >= 50);
    }
  }
});

test('円弧と高さの印の両方に収まるかを翼端まで判定する',()=>{
  for (const bank of [0,.1,.35,-.35]) {
    const [a,b] = [64,66].map(f=>sample(f,{bank}));
    const points = ringAlignment(a,tips,gate);
    assert.equal(points.length,3);
    const [split] = ringJudge(tips,[gate]).advance([a,b]);
    assert.equal(points.every(({x,y})=>Math.abs(y)<=1 && x*x+(y*gate.opening/gate.width)**2<=1),split.pass);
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
        return ringJudge(hull.wingTips,course).advance(run.samples).map(split=>split.pass);
      };
      for (const heading of [-2,0,2]) assert.notDeepEqual(fly(heading,[]),[true,true,true]);
      const controls = level === 'normal'
        ? [[1,25,.75,-1],[2,72,1.65,0,1],[2,23,.55,1]]
        : [[0,53,1.4,0,-1],[0,31,.8,-1],[1,54,2.7,0,1],[1,22,.8,1],[2,21,.55,-1]];
      assert.deepEqual(fly(0,controls),[true,true,true]);
      // Every offered phase admits a line with both aircraft. Adjust only
      // hold time of the turn to compensate for drift, not the flight model.
      for (const offset of courseWinds[level]) {
        assert.notDeepEqual(fly(0,[],offset),[true,true,true],id+' idle '+level+' '+offset);
        for (const axis of [true,false]) {
          const single = controls.filter(step=>Boolean(step[4])===axis);
          assert.notDeepEqual(fly(0,single,offset),[true,true,true],id+' single axis '+level+' '+offset);
        }
        const passes = [1,.72,1.24,.5,1.55].some(factor =>
          fly(0,controls.map(([i,r,h,p,c])=>[i,r,c?h*factor:h,p,c]),offset).filter(Boolean).length === 3);
        assert.ok(passes,id+' '+level+' wind '+offset);
      }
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
  const right = ringAlignment(start,tips,tilted)[2];
  assert.ok(right.x>1);
  const [miss] = ringJudge(tips,[tilted]).advance([start,sample(74,{right:10})]);
  assert.equal(miss.reason,'right');
});
