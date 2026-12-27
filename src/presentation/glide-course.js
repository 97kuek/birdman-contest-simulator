import { drawCourseWind, ringsForWeather, ringJudge } from '../domain/glide-rings.js';
import { byId as $ } from './dom.js';
import './glide-course.css';

const direction = {high:'上',low:'下',left:'左',right:'右'};
const part = {body:'胴体',left:'左翼',right:'右翼'};
const tips = {high:'少し早めに機首を下げよう',low:'手前で少し機首を上げよう',
  left:'早めに右へ向けよう',right:'早めに左へ向けよう'};

function missText(split) {
  const metres = split.error < .1 ? Math.ceil(split.error*100)+' cm' : split.error.toFixed(1)+' m';
  return part[split.part]+'が'+direction[split.reason]+'に '+metres;
}

export function gateMoment(splits, total, duration) {
  const index = splits.findIndex(s=>!s.pass);
  const number = index < 0 ? splits.length+1 : index+1;
  const missed = splits[index];
  const complete = index < 0 && splits.length === total;
  const t = missed?.time ?? (complete ? splits.at(-1).t : duration);
  const label = complete ? '全通過' : number+'個目　'+(missed ? missText(missed) : '未到達');
  return {kind:'gate',t,from:Math.max(0,t-3),label,
    advice:missed ? tips[missed.reason] : ''};
}

export function setupGlideCourse(courseMarkers) {
  const marks = courseMarkers();
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const hud = document.createElement('div');
  hud.id = 'glide-course';
  hud.hidden = true;
  hud.innerHTML = '<b role="status"></b><span></span><span></span>';
  const [count, hint, feedback] = hud.children;
  const streaks = document.createElement('div');
  streaks.id = 'gate-flash';
  streaks.setAttribute('aria-hidden','true');
  $('viewer').append(hud,streaks);
  // No persistence or ranking submission for the recreational course.
  const memory = new Map();
  const storage = { getItem: key => memory.get(key), setItem: (key,value) => memory.set(key,value) };
  let judge, course, weather, offset, approach = 0, moment;
  function display(splits, sample, replay = false) {
    const {forward,t} = sample;
    const passed = splits.filter(s=>s.pass).length;
    const label = '通過 ' + passed + ' / ' + course.length;
    const next = course[splits.length], last = splits.at(-1);
    const all = passed === course.length;
    const note = next ? 'あと ' + Math.max(0, Math.ceil(next.forward-forward)) + ' m' : '';
    const flash = last && t-last.t < (replay || all ? 1.9 : 1.15)
      ? (last.pass ? (all ? 'PERFECT!' : '') : missText(last)) : '';
    if (feedback.textContent !== flash) feedback.textContent = flash;
    if (count.textContent !== label) count.textContent = label;
    if (hint.textContent !== note) hint.textContent = note;
    // The lens eases in and out on both sides of a gate, including on a miss.
    const distance = Math.min(...course.map(g=>Math.abs(g.forward-forward)));
    const f = Math.max(0,1-distance/27);
    approach = f*f*(3-2*f);
    marks.update(sample,splits,weather,motion.matches);
  }
  function score() {
    return {passed:judge.splits.filter(s=>s.pass).length,total:course.length};
  }
  function result(run) {
    const splits = judge.advance(run.samples);
    const {passed,total} = score();
    const perfect = passed===total;
    moment = gateMoment(splits,total,run.duration);
    const board = $('record-board').dataset;
    board.gates = String(passed);
    board.highlight = perfect ? 'perfect' : '';
    board.reaction = passed===total-1 ? 'close' : '';
    $('result-heading').textContent = perfect ? 'PERFECT!' : '輪くぐり';
    $('result-value').textContent = passed + ' / ' + total;
    $('result-unit').hidden = true;
    $('record-target').hidden = false;
    $('record-target').textContent = '着水距離　' + run.distance.toFixed(2) + ' m';
    $('record-detail').textContent = perfect ? '' : course.map((_,i) => (i+1) + '  ' +
      (splits[i] ? splits[i].pass ? '通過' : direction[splits[i].reason]+'に外れた' : '未到達')).join('　');
    $('record-official').hidden = true;
    $('share-result').hidden = $('result-ranking').hidden = true;
  }
  return {
    group: marks.group,
    get pending() { return judge && judge.splits.length < course.length; },
    get approach() { return approach; },
    storage: () => storage,
    wind(mode) {
      offset = drawCourseWind(mode,offset);
      return offset;
    },
    score,
    moment: () => moment,
    stage(stage, session, record) {
      marks.group.visible = ['align','countdown','flight','replay'].includes(stage);
      hud.hidden = !marks.group.visible || stage === 'countdown';
      streaks.hidden = stage !== 'flight';
      if (stage === 'align' || (stage === 'result' && record?.run)) {
        weather = stage === 'align' ? session.weather : record.run.weather;
        course = ringsForWeather(weather);
        marks.select(course);
        judge = ringJudge(session.hull.wingTips, course);
      }
      if (stage === 'align') {
        display([],session.onDeck);
        hint.textContent = course[0].yaw ? '左へ入り、早めに右へ' :
          course[2].yaw ? '最後の輪は右へ' : '白い印の間に両翼を';
      }
      if (stage === 'result' && record?.run) result(record.run);
    },
    live(samples) {
      const before = judge.splits.length;
      const splits = judge.advance(samples);
      for (let i=before; i<splits.length; ++i) {
        if (!splits[i].pass) continue;
        const {passed,total} = score();
        document.dispatchEvent(new CustomEvent('ring-pass',{detail:{
          gate:i+1,count:passed,perfect:passed===total,side:Math.sign(course[i].yaw)*.35,
        }}));
        if (!motion.matches) continue;
        count.animate([{transform:'scale(1.15)',color:'#ffcc45'}, {transform:'scale(1)'}], {duration:360});
        streaks.animate([{opacity:0,scale:.68},{opacity:.88,offset:.18},{opacity:0,scale:1.25}],
          {duration:passed===total ? 780 : 430,easing:'ease-out'});
      }
      display(splits,samples.at(-1));
    },
    replay(s) {
      display(judge.splits.filter(split=>split.t<=s.t),s,true);
    },
  };
}
