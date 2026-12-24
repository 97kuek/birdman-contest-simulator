import { navigation } from '../domain/ren-practice.js';
import { centerSeconds, missSeconds } from '../domain/ring-race.js';
import { byId as $ } from './dom.js';

function write(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

const turnLabel = { left:'次は左へ', right:'次は右へ', up:'次は上昇', down:'次は降下' };

export function raceHud(ghost) {
  const clock = $('ring-hud'), feedback = $('gate-feedback'), brief = $('course-brief');
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  let lastLeg = 0, until = 0, course, best;
  return {
    begin(route, category) {
      course = route;
      best = ghost.load(category);
      lastLeg = until = 0;
      write('course-name', route.name + '　' + route.required + ' / ' + route.gates.length + ' 通過で完走');
      write('course-tip', best != null ? '自己ベスト ' + best.toFixed(2) + '秒　水色の機影を追おう' :
        '中心 −' + centerSeconds + '秒＆加速回復　ミス +' + missSeconds + '秒');
    },
    stage(stage, powered) {
      clock.hidden = true;
      if (stage !== 'finish') feedback.hidden = true;
      brief.hidden = !powered || stage !== 'align';
    },
    update(sample) {
      const { courseLeg, right, groundSpeed, splits, missed, t } = sample;
      if (courseLeg > lastLeg) {
        const gate = course.gates[courseLeg-1], split = splits.at(-1);
        const side = Math.max(-.75,Math.min(.75,(gate.right-right)/gate.radius));
        if (!split.miss) document.dispatchEvent(new CustomEvent('ring-pass', { detail:{ speed:groundSpeed,side } }));
        const delta = ghost.delta(courseLeg,split.score);
        const gap = delta == null ? '' : '　自己比 ' + (delta > 0 ? '+' : '') + delta.toFixed(2) + '秒';
        const chain = split.streak > 1 ? split.streak + '連続中心' : '中心通過';
        const result = split.miss ? split.miss + 'に外れた　+' + missSeconds + '秒' :
          split.centered ? chain + '　−' + centerSeconds + '秒' : '通過';
        write('gate-grade', sample.courseTime != null ? '完走！　' + result : result);
        write('gate-gap',(!sample.courseTime && split.earned >= .05 ? '加速 +' + Number(split.earned.toFixed(1)) + '秒' : '') + gap);
        feedback.dataset.grade = split.miss ? 'miss' : split.centered ? 'center' : 'pass';
        until = t + 2.3;
        feedback.hidden = false;
        if (motion.matches) feedback.animate([{opacity:0,translate:'0 8px'}, {opacity:1,translate:'0 0'}], { duration:180 });
      }
      lastLeg = courseLeg;
      feedback.hidden = t >= until;
      const target = navigation(sample);
      if (!target) return;
      clock.hidden = false;
      if (target.upcoming && t >= until) {
        feedback.hidden = false;
        feedback.dataset.grade = 'ahead';
        write('gate-grade',turnLabel[target.upcoming]);
        write('gate-gap','');
      }
      const steer = target.turn ? (target.turn > 0 ? '→ ' : '← ')
        : target.climb ? (target.climb > 0 ? '↑ ' : '↓ ') : '';
      write('ring-next', target.number + '/' + course.gates.length);
      write('ring-metres',steer + Math.round(target.metres) + ' m');
      const score = t + missed * missSeconds - sample.centers * centerSeconds;
      write('race-time', score.toFixed(1) + ' s');
      clock.style.setProperty('--progress',target.progress);
      return ghost.position(t);
    },
  };
}
