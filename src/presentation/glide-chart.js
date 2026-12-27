import { controlSummary } from '../application/glide-review.js';
import { byId as $ } from './dom.js';

function sampleAt(points, time) {
  let i = Math.min(Math.floor(time * 4), points.length - 1);
  while (i && points[i][0] > time) i--;
  while (points[i+1]?.[0] <= time) i++;
  const [t,h,v,reserve] = points[i], next = points[i+1];
  if (!next) return [h,v,reserve];
  const f = Math.max(0,(time-t)/(next[0]-t));
  return [h+(next[1]-h)*f,v+(next[2]-v)*f,reserve==null?null:reserve+(next[3]-reserve)*f];
}

function signed(value) {
  const n = Math.round(value*10)/10;
  return (n > 0 ? '+' : '') + n.toFixed(1);
}

// All paths use the same scale and elapsed time since takeoff. Leave the
// remainder empty after contact rather than inventing a flight over the lake.
export function glideChart() {
  const chart = $('glide-chart'), toggle = $('chart-switch');
  const cursor = $('chart-cursor'), height = $('chart-height');
  let trial, current, scale, choices, choice, endTime, ceiling;

  function render() {
    const [, reference] = choices[choice];
    const paths = reference ? [current,reference] : [current];
    ceiling = Math.max(1,...paths.flatMap(p=>p.points.map(s=>s[1])));
    // Anchor the analysis ruler to the time under pilot control. A longer
    // comparison is clipped at the current contact instead of shrinking it.
    const duration = Math.max(.1,endTime);
    scale = 600 / duration;
    chart.parentElement.style.setProperty('--playable',endTime/duration);
    const path = trace => trace.points.map(([t,h],i)=>
      (i?'L':'M')+(t*scale).toFixed(2)+' '+(58-h*55/ceiling).toFixed(2)).join('');
    $('chart-flight').setAttribute('d',path(current));
    $('chart-reference').setAttribute('d',reference ? path(reference) : '');
    toggle.textContent = choices[choice][0] + (reference ? ' ' + (reference.cm/100).toFixed(2) + ' m' : '');
    toggle.dataset.reference = Boolean(reference);
    toggle.setAttribute('aria-label',toggle.textContent + '。比較する飛行を切り替える');
    chart.setAttribute('aria-label','離台後の高度変化　横軸 ' + duration.toFixed(1) + ' 秒');
  }
  let now;
  function update(time) {
    if (!current) return;
    now = time;
    const [h,v,reserve] = sampleAt(current.points,time);
    const difference = $('chart-difference');
    const [label,reference] = choices[choice];
    difference.hidden = !reference;
    if (reference) {
      const [rh,rv] = sampleAt(reference.points,time);
      difference.textContent = time <= Math.min(current.points.at(-1)[0],reference.points.at(-1)[0])
        && Number.isFinite(v-rv) ? label+'比　高度 '+signed(h-rh)+' m　対気速度 '+signed(v-rv)+' m/s' : '';
    }
    cursor.style.left=time*scale/6+'%';
    cursor.style.setProperty('--altitude',(58-h*55/ceiling)/60*100+'%');
    height.textContent = h.toFixed(1) + ' m';
    if(trial) $('chart-current').textContent=v.toFixed(1)+' m/s　スタミナ '+Math.round(reserve*100)+'%';
  }
  toggle.onclick = () => {
    choice = (choice + 1) % choices.length;
    render();
    update(now);
  };
  return {
    open(review,duration) {
      endTime=duration;
      current = review?.current;
      trial=!!review?.sections;
      chart.hidden = !current;
      $('chart-difference').hidden = true;
      const pilot=$('chart-pilot'), marker=$('chart-pull');
      if(pilot) {
        pilot.textContent=controlSummary(review?.skills);
        pilot.hidden=!pilot.textContent;
      }
      if(marker) {
        const pull=review?.skills?.pull;
        marker.hidden=!(pull>=0 && pull<=duration && duration>0);
        if(!marker.hidden)marker.style.left=100*pull/duration+'%';
      }
      if (!current) return;
      if(!trial) $('chart-current').textContent = '今回 ' + (current.cm/100).toFixed(2) + ' m';
      choices = [];
      const { last, record } = review;
      if (last) choices.push(['前回',last]);
      if (record && (record.cm !== last?.cm || JSON.stringify(record.points) !== JSON.stringify(last.points))) {
        choices.push([record.cm < current.cm ? '更新前' : '自己ベスト',record]);
      }
      toggle.hidden = !choices.length;
      choices.push(['比較なし',null]);
      choice = 0;
      render();
    },
    update,
  };
}
