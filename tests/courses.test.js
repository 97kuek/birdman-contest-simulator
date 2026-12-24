import assert from 'node:assert/strict';
import { test } from 'node:test';
import { courses } from '../src/domain/courses.js';
import { courseProgress } from '../src/application/course-progress.js';
import { FlightSession } from '../src/application/flight-session.js';

test('選択コースと中心通過のベストを端末に保存し、初完走だけを数える', () => {
  let value;
  const store = () => ({ getItem: () => value, setItem: (_,v) => { value = v; } });
  const progress = courseProgress(store);
  assert.equal(progress.cleared,0);
  progress.finish(0);
  progress.choose(5);
  progress.finish(11);
  progress.finish(4);
  const restored = courseProgress(store);
  assert.equal(restored.cleared,2);
  assert.equal(restored.current.id,5);
  assert.equal(restored.best(5),11);
  assert.equal(restored.best(1),0);
  assert.equal(restored.best(2),-1);
});

const hull = [[-1,-.45],[1,-.45],[7,.4],[0,.9,-16.1],[0,.9,16.1]];
const clip = (x,m) => Math.max(-m,Math.min(m,x));
for (const course of courses) {
  test(course.name + 'は昼の初級で舵とペダルだけで完走できる', () => {
    const session = new FlightSession(hull,'day-easy',()=>0,undefined,'ren');
    session.prepareAttempt(0);
    const run = session.startAttempt({ringCourse:true,courseId:course.id,keepHistory:false});
    const start = session.launch.duration;
    let s = run.advance(start,0,0,203).sample;
    for (let k=1; k<3900 && s.courseTime == null; k++) {
      const target = course.gates[s.courseLeg];
      // Follow the piecewise linear route with a 38 m lookahead.
      const ahead = s.forward+38;
      let idx = course.gates.findIndex(p=>p.forward>ahead);
      if (idx===-1) idx=course.gates.length-1;
      const a = course.gates[idx-1] ?? {forward:0,right:0}, b = course.gates[idx];
      const steer = a.right+(ahead-a.forward)*(b.right-a.right)/(b.forward-a.forward);
      const error = Math.atan2(steer-s.right,38)-s.track;
      const bank = clip(.68*error-1.1*s.yawRate,.18);
      const rudder = clip(4*(bank-s.bank)-3*s.rollRate-.7*s.yawRate,1);
      const elevator = clip(.07*(Math.min(target.height,9)-s.height)-.23*s.verticalSpeed-.2*s.pitch,.6);
      s = run.advance(start+k*.1,elevator,rudder,s.height<target.height-.6?300:203).sample;
      assert.ok(s && !s.courseMiss);
    }
    assert.equal(s.courseLeg,course.gates.length);
    assert.ok(s.courseTime>0);
    assert.equal(s.missed,0);
    const coast = run.coastAfterFinish(2);
    assert.equal(coast.courseTime,s.courseTime);
    assert.ok(coast.forward>s.forward);
    assert.equal(coast.courseLeg,s.courseLeg);
    assert.ok(s.centers>0 && s.centers<=course.gates.length);
  });
}
