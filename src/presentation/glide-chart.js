import { byId as $ } from './dom.js';

function heightAt(points, time) {
  const i = Math.min(Math.floor(time * 4), points.length - 1);
  const [t, h] = points[i], next = points[i+1];
  if (!next || next[0] <= t) return h;
  return h + (next[1] - h) * Math.min(1, Math.max(0,(time-t)/(next[0]-t)));
}

// All paths use the same scale and elapsed time since takeoff. Leave the
// remainder empty after contact rather than inventing a flight over the lake.
export function glideChart() {
  const chart = $('glide-chart'), toggle = $('chart-switch');
  const cursor = $('chart-cursor'), height = $('chart-height');
  let current, scale, choices, choice;

  function render() {
    const [, reference] = choices[choice];
    const paths = reference ? [current,reference] : [current];
    const top = Math.max(1,...paths.flatMap(p=>p.points.map(s=>s[1])));
    const duration = Math.max(.1,...paths.map(p=>p.points.at(-1)[0]));
    scale = 600 / duration;
    const path = trace => trace.points.map(([t,h],i)=>
      (i?'L':'M')+(t*scale).toFixed(2)+' '+(58-h*55/top).toFixed(2)).join('');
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
    now = Math.min(time, current.points.at(-1)[0]);
    cursor.setAttribute('transform','translate(' + now*scale + ' 0)');
    height.textContent = heightAt(current.points,now).toFixed(1) + ' m';
  }
  toggle.onclick = () => {
    choice = (choice + 1) % choices.length;
    render();
    update(now);
  };
  return {
    open(review) {
      current = review?.current;
      chart.hidden = !current;
      if (!current) return;
      $('chart-current').textContent = '今回 ' + (current.cm/100).toFixed(2) + ' m';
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
