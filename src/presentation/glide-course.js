import { gateDistance, ringsForWeather, ringJudge, ringOutcome } from '../domain/glide-rings.js';
import { byId as $ } from './dom.js';
import './glide-course.css';

const direction = {high:'上',low:'下',left:'左',right:'右'};
const tips = {high:'少し早めに機首を下げよう',low:'手前で少し機首を上げよう',
  left:'早めに右へ向けよう',right:'早めに左へ向けよう'};

function missText(split) {
  const metres = split.error < .1 ? Math.ceil(split.error*100)+' cm' : split.error.toFixed(1)+' m';
  return direction[split.reason]+'に '+metres;
}

export function gateMoment(splits, total, duration) {
  const index = splits.findIndex(s=>!s.pass);
  const number = index < 0 ? splits.length+1 : index+1;
  const missed = splits[index];
  const complete = index < 0 && splits.length === total;
  const t = missed?.t ?? (complete ? splits.at(-1).t : duration);
  const label = complete ? '全通過' : number+'個目　'+(missed ? missText(missed) : '未到達');
  return {kind:'gate',index:complete ? total-1 : index,t,from:Math.max(0,t-3),label,
    advice:missed ? tips[missed.reason] : complete ? '最後の輪　精度 '+splits.at(-1).accuracy+' / 20' : ''};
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
  // Keep the distance replay history separate. Points use the shared leaderboard.
  const memory = new Map();
  const storage = { getItem: key => memory.get(key), setItem: (key,value) => memory.set(key,value) };
  let judge, course, weather, approach = 0, moment;
  function display(splits, sample, replay = false) {
    const {t} = sample;
    const passed = splits.filter(s=>s.pass).length;
    const label = passed + ' / ' + course.length;
    const next = course[splits.length], last = splits.at(-1);
    const all = passed === course.length;
    const stretch = Math.floor(judge.stretch(sample));
    const remaining = next && Math.max(0, Math.ceil(gateDistance(sample,next)));
    const cue = next && remaining > 12 && remaining < 72 ?
      (next.height < 3 && sample.height > next.height+2 ? '低い輪' :
        Math.abs(next.right-sample.right) > 7 ? (next.right > sample.right ? '右の輪' : '左の輪') : '') : '';
    const note = next ? (cue ? cue+'　' : 'あと ') + remaining + ' m' : stretch >= 5 ? '最後の輪から '+stretch+' m' : splits.reduce((n,s)=>n+s.points,0)+' 点';
    const flash = last && t-last.t < (replay || all ? 1.8 : 1.15)
      ? (last.pass ? (last.accuracy>=16?'ど真ん中！ ':'')+'+'+last.points : missText(last)) : '';
    if (feedback.textContent !== flash) feedback.textContent = flash;
    if (count.textContent !== label) count.textContent = label;
    if (hint.textContent !== note) hint.textContent = note;
    // The lens eases in and out on both sides of a gate, including on a miss.
    const distance = Math.min(...course.map(g=>Math.abs(gateDistance(sample,g))));
    const f = Math.max(0,1-distance/27);
    approach = f*f*(3-2*f);
    marks.update(sample,splits,weather,motion.matches);
  }
  function score() {
    return judge.score();
  }
  function result(run) {
    const splits = judge.advance(run.samples);
    const {passed,total,points} = score();
    const {complete,perfect} = ringOutcome({passed,total,points});
    moment = gateMoment(splits,total,run.duration);
    const board = $('record-board').dataset;
    board.gates = String(passed);
    board.total = String(total);
    board.highlight = perfect ? 'perfect' : complete ? 'clear' : '';
    board.reaction = passed===total-1 ? 'close' : '';
    $('result-heading').textContent = perfect ? 'PERFECT!' : complete ? '全通過！' : '輪くぐり';
    $('result-value').textContent = points;
    $('result-unit').textContent = '点';
    $('result-unit').hidden = false;
    $('record-target').hidden = false;
    $('record-target').textContent = passed+' / '+total+' 通過　'+run.distance.toFixed(2)+' m';
    $('record-detail').textContent = complete ? '最後の輪から '+judge.stretch(run.samples.at(-1)).toFixed(1)+' m' : moment.label;
    $('record-official').hidden = true;
    $('share-result').dataset.text = '輪くぐりで '+passed+' / '+total+' 通過、'+points+' 点！ #びわ湖グライド';
  }
  return {
    group: marks.group,
    get approach() { return approach; },
    storage: () => storage,
    score, result,
    moment: () => moment,
    inspection() {
      return course.map((g,i)=>{
        const s = judge.splits[i];
        if (!s) return {label:'未到達'};
        const label = s.pass ? s.points+'点' : direction[s.reason]+'外';
        const where = (value,positive,negative) => Math.abs(value)<.05 ? '' :
          (value>0 ? positive : negative)+Math.abs(value).toFixed(1)+' m';
        const line = [where(s.x,'右','左'),where(s.y,'上','下')].filter(Boolean).join('　');
        return {label,t:s.t,index:i,kind:'gate',from:Math.max(0,s.t-2.8),
          description:(i+1)+'個目　'+(s.pass ? line || '中心' : missText(s)),
          advice:s.pass ? '中心 +'+s.accuracy : tips[s.reason]};
      });
    },
    shot(t,focus) {
      return focus?.index>=0 ? {elapsed:t-focus.t, yaw:course[focus.index].yaw} : null;
    },
    stage(stage, session) {
      marks.group.visible = ['align','countdown','flight','replay'].includes(stage);
      hud.hidden = !marks.group.visible || stage === 'countdown';
      streaks.hidden = stage !== 'flight';
      if (stage === 'align') {
        weather = session.weather;
        course = ringsForWeather(weather);
        marks.select(course);
        judge = ringJudge(course);
        display([],session.onDeck);
        hint.textContent = '';
        feedback.textContent = course.length===5 ? '低い輪から右へ切り返そう' : course.length===4 ? '2つ目は低めに' : '輪の中心を狙おう';
      }
    },
    live(samples) {
      const before = judge.splits.length;
      const splits = judge.advance(samples);
      for (let i=before; i<splits.length; ++i) {
        if (!splits[i].pass) continue;
        const {passed,total} = score();
        document.dispatchEvent(new CustomEvent('ring-pass',{detail:{
          gate:i+1,count:passed,perfect:ringOutcome(score()).perfect,side:Math.sign(course[i].yaw)*.35,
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
