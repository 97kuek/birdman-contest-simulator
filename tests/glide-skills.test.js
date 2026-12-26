import {gliderWarnings} from '../src/domain/flight-warnings.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stableGlide } from '../src/domain/glide-state.js';
import { glideSkills, pilotMarks, skillQuiet } from '../src/application/glide-skills.js';
import { flyingSkills } from '../src/application/glide-review.js';
import { replayNote } from '../src/presentation/replay-note.js';

const cruise = { speed:10, bank:0, bottomHeight:5, verticalSpeed:-.3 };

// Track drifts left at 0.05 rad/s. A right rudder from 6 s stops it.
function drifting(stops, crosswind = 1.5) {
  let track = 0, prev = 4;
  return Array.from({ length:161 }, (_, i) => {
    const t = 4 + i * .05;
    const rate = stops && t >= 6 ? -.05 * Math.exp(-(t - 6) / .3) : -.05;
    track += rate * (t - prev);
    prev = t;
    return { ...cruise, t, track, crosswind, pathLength:t * 10 };
  });
}

// Descending at 0.9 m/s below 2.5 m, then sinking at 0.5 m/s from 9.5 s.
const landing = Array.from({ length:16 }, (_, i) => ({
  ...cruise, t:9 + i / 10, bottomHeight:2.6 - .04 * i, verticalSpeed:i < 5 ? -.9 : -.5,
}));

test('安定巡航の条件は計器と講評で共通。境界と失速を区別する', () => {
  assert.equal(stableGlide(10.5, 10, -.84, .11, 0), true);
  assert.equal(stableGlide(9.5, 10, .84, -.11, -.2), true);
  assert.equal(stableGlide(10.51, 10, -.3, 0, 0), false);
  assert.equal(stableGlide(10, 10, -.85, 0, 0), false);
  assert.equal(stableGlide(10, 10, -.3, .12, 0), false);
  assert.equal(stableGlide(10, 10, -.3, 0, .01), false);
  assert.equal(stableGlide(10, 10, -.3, 0, true), false);
  assert.equal(stableGlide(10, undefined, -.3, 0, 0), false);
});

test('無入力の巡航は飛行中も結果でも褒めない', () => {
  const observe = glideSkills(10);
  for (let t = 0; t <= 12; t += .1) assert.equal(observe({ ...cruise, t }, 0), undefined);
  const samples = Array.from({ length:121 }, (_, i) => ({ ...cruise, t:i / 10 }));
  const skills = flyingSkills({ samples }, 10);
  assert.ok(skills.cruise >= 10);
  assert.deepEqual(skills.marks, []);
  assert.match(skills.debrief, /^無操作　.*↓/);
});

test('横風の流れに逆らう当て舵で進路が止まった時だけ横風修正とする', () => {
  const fly = (direction, samples) => {
    const read = pilotMarks(10), found = [];
    for (const s of samples) {
      const mark = read(s, 0, s.t >= 6 ? direction : 0);
      if (mark) found.push(mark.id);
    }
    return found;
  };
  assert.deepEqual(fly(1, drifting(true)), ['crosswind']);
  assert.deepEqual(fly(-1, drifting(false)), []);
  assert.deepEqual(fly(1, drifting(true, 0)), []);
  const skills = flyingSkills({ samples:drifting(true), turnInputs:[{ start:6, end:12, direction:1 }] }, 10);
  assert.deepEqual(skills.marks, ['crosswind']);
  assert.match(skills.debrief, /^操作が効いた　当て舵で横風の流れ 2\.\d → [01]\.\d °\/秒$/);
  const wrong = flyingSkills({ samples:drifting(false), turnInputs:[{ start:6, end:12, direction:-1 }] }, 10);
  assert.doesNotMatch(wrong.debrief, /操作が効いた|無操作/);
  assert.ok(wrong.debrief.length>0);
});

test('着水前の機首上げで沈下が減ると伸ばしと判定し、水面近くでも伝える', () => {
  const pull = [{ start:9.2, end:10.6, direction:1 }];
  const skills = flyingSkills({ samples:landing, inputs:pull }, 10);
  assert.deepEqual(skills.marks, ['stretch']);
  assert.equal(skills.debrief, '操作が効いた　着水前の伸ばしで沈下 0.9 → 0.5 m/s');
  assert.match(flyingSkills({ samples:landing }, 10).debrief, /^無操作　/);
  const calls = (quiet) => {
    const observe = glideSkills(10);
    return landing.map(s => observe(s, s.t >= 9.2 ? 1 : 0, quiet)).filter(Boolean);
  };
  assert.deepEqual(calls('low'), [{ id:'stretch', text:'ナイス伸ばし！', cue:'clean' }]);
  assert.deepEqual(calls(true), []);
});

test('リプレイの分析に操作の振り返りを集約する', () => {
  const score = { personal:'improved', metres:'210.00', best:21000, praise:'200 m 突破！',
    note:'水面が近づいたら　↓を短く入れて機首を少し上げよう' };
  const show = (skills, extra) => replayNote({ ...score, skills, ...extra?.score }, 'keys');
  assert.equal(show({ manual:false, debrief:'無操作　' + score.note }), '無操作　' + score.note);
  assert.equal(show({ manual:true, debrief:'操作が効いた　着水前の伸ばしで沈下 0.9 → 0.5 m/s' }),
    '操作が効いた　着水前の伸ばしで沈下 0.9 → 0.5 m/s');
  assert.equal(show({ manual:true, debrief:'操作あり　機首を上げ続けて失速　↓を早めに離そう' }, { score:{ controlTip:true } }),
    '操作あり　機首を上げ続けて失速　↓を早めに離そう');
  assert.equal(show(undefined), score.note);
  // Hands-off flights of a custom design keep the design comparison.
  assert.equal(show({ manual:false, debrief:'無操作　' + score.note },
    { score:{ trial:{ fix:'尾翼角を少し上げよう' } } }), '尾翼角を少し上げよう');
});

test('操作の問題がある時は良い判定より次に変える1点を優先する', () => {
  const samples = landing.map(s => ({ ...s, stallExcess:s.t >= 9.4 ? .1 : -.1 }));
  const skills = flyingSkills({ samples, inputs:[{ start:9.2, end:10.6, direction:1 }] }, 10);
  assert.deepEqual(skills.marks, []);
  assert.match(skills.debrief, /失速/);
});

test('0.2 mで沈下が緩んでも警告中は黙り、回復したら一度だけ伸ばしを伝える',()=>{
  const observe=glideSkills(10);
  const advance=(t,bottomHeight,verticalSpeed)=>{
    const s={...cruise,t,bottomHeight,verticalSpeed};
    const reading=gliderWarnings(s,bottomHeight);
    return observe(s,1,skillQuiet(s,reading,false));
  };
  assert.equal(advance(9,.48,-.9),undefined);
  assert.equal(advance(9.4,.2,-.35),undefined);
  assert.equal(advance(9.5,.19,.1),undefined);
  assert.equal(advance(10,.55,.6).id,'stretch');
  assert.equal(advance(11,1.1,.2),undefined);
});
