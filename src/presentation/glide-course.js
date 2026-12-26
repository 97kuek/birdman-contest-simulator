import { ringsForWeather, ringJudge, ringSightPoints } from '../domain/glide-rings.js';
import { byId as $ } from './dom.js';
import './glide-course.css';

const missed = { high:'上に外れた', low:'下に外れた', left:'左に外れた', right:'右に外れた' };

export function setupGlideCourse(courseMarkers) {
  const marks = courseMarkers();
  const hud = document.createElement('div');
  hud.id = 'glide-course';
  hud.hidden = true;
  hud.innerHTML = '<b></b><span></span>';
  const [count, hint] = hud.children;
  const sight = ringSight(hud);
  count.setAttribute('role','status');
  $('viewer').append(hud);
  // Keep trial bests and replay traces in this page only.
  const memory = new Map();
  const storage = { getItem: key => memory.get(key), setItem: (key,value) => memory.set(key,value) };
  let judge, course, tips;
  function display(splits, sample) {
    const {forward,t} = sample;
    const passed = splits.filter(s=>s.pass).length;
    const label = '通過 ' + passed + ' / ' + course.length;
    const next = course[splits.length], last = splits.at(-1);
    const all = passed === course.length;
    const feedback = last && t-last.t < .85;
    const note = feedback ? (last.pass ? (all ? '全通過！' : 'ナイス！') : missed[last.reason])
      : next ? 'あと ' + Math.max(0, Math.ceil(next.forward-forward)) + ' m' : '着水まで飛ぼう';
    if (count.textContent !== label) count.textContent = label;
    if (hint.textContent !== note) hint.textContent = note;
    sight(next && !feedback && sample.wing && forward > 0 ? ringSightPoints(sample, tips, next) : null);
    marks.update(forward, splits);
  }
  return {
    group: marks.group,
    get pending() { return judge && judge.splits.length < course.length; },
    storage: () => storage,
    stage(stage, session, record) {
      marks.group.visible = ['align','countdown','flight','replay'].includes(stage);
      hud.hidden = !marks.group.visible || stage === 'countdown';
      if (stage === 'align' || (stage === 'result' && record?.run)) {
        course = ringsForWeather(stage === 'align' ? session.weather : record.run.weather);
        marks.select(course);
        tips = session.hull.wingTips;
        judge = ringJudge(tips, course);
      }
      if (stage === 'align') {
        display([], {forward:0, t:0});
        hint.textContent = course[0].yaw ? '左へ入り、早めに右へ' :
          course[2].yaw ? '最後の輪は右へ' : '翼の先まで輪の中へ';
      }
      if (stage === 'result' && record?.run) {
        const splits = judge.advance(record.run.samples);
        const total = splits.filter(s=>s.pass).length;
        $('result-heading').textContent = '着水距離';
        $('record-target').hidden = false;
        $('record-target').textContent = '輪くぐり　' + total + ' / ' + course.length;
        $('record-detail').textContent = course.map((_,i) => (i+1) + '  ' +
          (splits[i] ? splits[i].pass ? '通過' : missed[splits[i].reason] : '未到達')).join('　');
        $('record-official').hidden = true;
        $('share-result').hidden = $('result-ranking').hidden = true;
      }
    },
    live(samples) {
      const before = judge.splits.length;
      const splits = judge.advance(samples);
      for (let i=before; i<splits.length; ++i) {
        const split = splits[i];
        if (!split.pass) continue;
        document.dispatchEvent(new CustomEvent('ring-pass',{detail:{ speed:split.speed, side:0 }}));
        if (matchMedia('(prefers-reduced-motion: no-preference)').matches)
          count.animate([{transform:'scale(1.15)',color:'#ffcc45'}, {transform:'scale(1)'}], {duration:360});
      }
      display(splits,samples.at(-1));
    },
    replay(s) {
      display(judge.splits.filter(split=>split.t<=s.t),s);
    },
  };
}

// The cockpit hides the wingtips. Show their current position relative to
// the next opening, using the same bank and flex as the crossing test.
function ringSight(hud) {
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 116;
  canvas.setAttribute('aria-hidden','true');
  hud.append(canvas);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(2,0,0,2,canvas.width/2,canvas.height/2);
  ctx.lineCap = ctx.lineJoin = 'round';
  return points => {
    if (canvas.hidden !== !points) canvas.hidden = !points;
    if (!points) return;
    ctx.clearRect(-60,-29,120,58);
    ctx.beginPath();
    ctx.ellipse(0,0,47,17,0,0,Math.PI*2);
    ctx.fillStyle = '#073b52be';
    ctx.fill();
    ctx.strokeStyle = '#073b52';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    const inside = points.every(({x,y})=>x*x+y*y<=1);
    const [body,left,right] = points.map(({x,y})=>[
      Math.max(-56, Math.min(56,x*47)), Math.max(-21,Math.min(23,-y*17)),
    ]);
    ctx.beginPath();
    ctx.moveTo(...left);
    ctx.lineTo(body[0],body[1]-3);
    ctx.lineTo(...right);
    ctx.moveTo(body[0],body[1]-4);
    ctx.lineTo(body[0],body[1]+2);
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#073b52';
    ctx.stroke();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = inside ? '#7bffde' : '#ffcb46';
    ctx.stroke();
  };
}
