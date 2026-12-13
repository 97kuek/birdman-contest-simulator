import { gustReplay } from './gust-replay.js';
import { timePlot, svg } from './time-plot.js';
import { gustTrial } from '../domain/ren-vibration.js';
import { torsionResponse } from '../domain/ren-torsion.js';
import { RADIANS_PER_DEGREE } from '../domain/units.js';
import { AIR_DENSITY, CRUISE_AIRCRAFT, runCruiseTrial } from '../domain/powered-cruise.js';

const aircraft = document.querySelector('#aircraft');
const power = document.querySelector('#power');

function renderTrial() {
  document.getElementById('torsion').hidden = aircraft.value !== 'ren';
  const plane = CRUISE_AIRCRAFT[aircraft.value];
  const watts = plane.power * Number(power.value);
  const samples = runCruiseTrial(aircraft.value, watts);
  const final = samples.at(-1);
  document.querySelector('#result').textContent =
    plane.power + ' W → ' + watts + ' W　｜　60秒間の水平距離 ' + final.distance.toFixed(1) + ' m';
  const rows = [0, 30, 31, 35, 45, 60].map(second => {
    const { rpm, thrust, speed, height } = samples[second];
    const row = document.createElement('tr');
    const time = document.createElement('th');
    time.scope = 'row';
    time.textContent = second;
    row.append(time);
    for (const value of [rpm.toFixed(1), thrust.toFixed(1), speed.toFixed(2), (Math.round(height * 100) / 100).toFixed(2)]) {
      row.insertCell().textContent = value;
    }
    return row;
  });
  document.querySelector('#readings').replaceChildren(...rows);
}

document.querySelector('form').addEventListener('change', renderTrial);
renderTrial();

const torsion = document.getElementById('torsion');
const plots = document.getElementById('response-plots');
const replayPanel = document.querySelector('#gust-replay');
let replay, worker;
const cursors = [];
const mode = document.getElementById('gust-mode');
const airspeed = document.getElementById('airspeed');
const fixedNote = document.getElementById('rig-note');
const freeNote = document.getElementById('free-note');

function responsePlot(samples, title, names, fields, factor, decimals) {
  const figure = document.createElement('figure');
  const caption = document.createElement('figcaption');
  const name = document.createElement('strong');
  name.textContent = title + '（ピーク）';
  caption.append(name);
  figure.append(caption);
  plots.append(figure);
  const lines = fields.map(key => samples.map(s => factor * s[key]));
  const peaks = lines.map(points => points.reduce((a, b) => Math.abs(a) > Math.abs(b) ? a : b));
  const min = Math.min(0, ...lines[0], ...lines[1]);
  const max = Math.max(0, ...lines[0], ...lines[1]);
  const interval = (max - min) / 4;
  const scale = 10 ** Math.floor(Math.log10(interval || 1));
  const step = Math.ceil(interval / scale) * scale || 1;
  const ticks = [];
  for (let i = Math.floor(min / step); i <= Math.ceil(max / step); i++) ticks.push(+(i * step).toFixed(decimals));
  const { g, x, y, top, bottom } = timePlot(figure, title + '、突風開始から5秒間', ticks,
    [0, 1, 2, 3, 4, 5], [0, 1], { width: 350, height: 145, left: 48 });
  if (mode.value !== 'fixed') {
    const node = svg('line', { y1: top, y2: bottom, visibility: 'hidden', stroke: '#223d59', 'stroke-width': 1 }, g);
    cursors.push({ node, xAt: x });
  }
  lines.forEach((values, i) => {
    const label = document.createElement('span');
    label.className = i ? 'imu' : 'model';
    const peakTime = samples[values.indexOf(peaks[i])].t;
    label.textContent = names[i] + ' ' + peaks[i].toFixed(decimals) + '（' + peakTime.toFixed(2) + '秒）';
    caption.append(label);
    const points = [];
    for (let j = 0; j < values.length; j += 2)
      points.push(x(samples[j].t).toFixed(2) + ',' + y(values[j]).toFixed(2));
    const color = i ? '#aa4c10' : '#057469';
    svg('circle', { cx: x(peakTime), cy: y(peaks[i]), r: 2.8, fill: color }, g);
    svg('polyline', { points: points.join(' '), stroke: color, fill: 'none',
      'stroke-width': 2, 'stroke-dasharray': i ? '5 3' : 'none' }, g);
  });
}

function pairedPlot(samples, title, field, factor, decimals) {
  responsePlot(samples, title, ['左翼', '右翼'], ['left' + field, 'right' + field], factor, decimals);
}

let frame, revision = 0, fixedSpeed;
function stopWorker() {
  worker?.terminate();
  worker = null;
}

function compareFree(parameters, side, current) {
  if (!torsion.open || current !== revision) return;
  plots.textContent = '計算中…';
  function failed(error) {
    stopWorker();
    if (mode.value !== 'fixed') plots.textContent = '自由飛行の試験に失敗しました。条件を変更して再試行してください。';
    console.error(error);
  }
  try {
    if (!worker) {
      worker = new Worker(new URL('./gust-worker.js', import.meta.url), { type: 'module' });
      worker.onerror = failed;
      worker.onmessage = displayFree;
    }
    worker.postMessage({ parameters, side, current });
  } catch (error) {
    failed(error);
  }
}

function displayFree({ data: { samples, current, offset } }) {
  if (current !== revision || !torsion.open) return;
  if (!samples) {
    plots.textContent = '微小変形の範囲を超えたため試験を中断しました。';
    return;
  }
  plots.replaceChildren();
  const labels = ['ねじれ固定', 'ねじれあり'];
  responsePlot(samples, '機体の傾き °', labels, ['lockedBank', 'bank'], 1 / RADIANS_PER_DEGREE, 4);
  responsePlot(samples, 'ピッチ °', labels, ['lockedPitch', 'pitch'], 1 / RADIANS_PER_DEGREE, 4);
  pairedPlot(samples, '翼端のたわみ mm', 'Bend', 1000, 2);
  pairedPlot(samples, '翼端のねじれ °', 'Twist', 1 / RADIANS_PER_DEGREE, 4);
  replay(samples, offset, cursors);
}

function renderDivergence() {
  const current = ++revision;
  replay();
  cursors.length = 0;
  const free = mode.value !== 'fixed';
  fixedNote.hidden = free;
  freeNote.hidden = !free;
  if (free !== airspeed.disabled) {
    if (free) fixedSpeed = airspeed.value;
    airspeed.value = free ? CRUISE_AIRCRAFT.ren.speed : fixedSpeed;
    airspeed.disabled = free;
  }
  function parameter(id, format) {
    const input = document.getElementById(id);
    const value = input.valueAsNumber, text = format(value);
    torsion.querySelector('output[for="' + id + '"]').textContent = text;
    input.setAttribute('aria-valuetext', text);
    return value;
  }
  const rigidity = parameter('rigidity', v => v.toLocaleString('ja-JP') + ' N·m²');
  const offset = parameter('offset', v => v === 0 ? '同じ位置' : (v > 0 ? '後方 ' : '前方 ') + Math.abs(v) + ' %翼弦') / 100;
  const speed = parameter('airspeed', v => v.toFixed(1) + ' m/s');
  const result = torsionResponse({ rigidity, offset, speed });
  const out = document.getElementById('torsion-result');
  const unstable = result.ratio >= 1;
  out.dataset.unstable = String(unstable);
  const percent = gain => (gain * 100).toFixed(1) + '%';
  const limit = Math.sqrt(2 * result.criticalPressure / AIR_DENSITY);
  const lines = [
    Number.isFinite(limit)
      ? (unstable ? '静的発散域' : '復元力あり') + '　換算発散速度 ' + limit.toFixed(2) + ' m/s'
      : 'この条件では正の発散動圧がありません。',
    '限界動圧に対する割合　同方向 ' + percent(result.symmetric) + ' ／ 逆方向 ' + percent(result.antisymmetric),
  ];
  if (unstable) {
    lines.push('安定した釣り合いが得られないため、ねじれ量は表示しません。');
  } else if (result.leftTip === undefined) {
    lines.push('この迎角変化では基準状態に近い釣り合いを確認できませんでした。');
  } else {
    const angle = tip => (tip / RADIANS_PER_DEGREE).toFixed(3) + '°';
    const force = value => value.toFixed(2) + ' N';
    lines.push('翼端のねじれ　左 ' + angle(result.leftTip) + ' ／ 右 ' + angle(result.rightTip),
      '左右の揚力差　固定時 ' + force(result.rigidLiftDifference) + ' → ねじれ後 ' + force(result.liftDifference));
  }
  out.textContent = lines.join('\n');
  const cg = parameter('wing-cg', v => '前縁から ' + v + '%翼弦') / 100;
  const damping = parameter('damping', v => v + '%') / 100;
  cancelAnimationFrame(frame);
  document.getElementById('vibration').hidden = unstable;
  plots.replaceChildren();
  if (!free || unstable) stopWorker();
  if (!torsion.open || unstable) return;
  const parameters = { speed, rigidity, offset, cg, damping };
  if (free) {
    // Coalesce slider movement before starting two 5-second integrations.
    setTimeout(() => { compareFree(parameters, mode.value, current); }, 120);
    return;
  }
  frame = requestAnimationFrame(() => {
    const { samples, truncated } = gustTrial(parameters);
    if (truncated) {
      plots.textContent = '微小変形の範囲を超えたため試験を中断しました。';
      return;
    }
    pairedPlot(samples, '翼端のたわみ mm', 'Bend', 1000, 2);
    pairedPlot(samples, '翼端のねじれ °', 'Twist', 1 / RADIANS_PER_DEGREE, 4);
  });
}
export function startWingTrial(createView) {
  replay = gustReplay(replayPanel, createView);
  torsion.addEventListener('input', e => { if (!replayPanel.contains(e.target)) renderDivergence(); });
  torsion.addEventListener('toggle', e => {
    if (e.target !== torsion) return;
    if (torsion.open) renderDivergence();
    else { stopWorker(); replay(); }
  });
  if (location.hash === '#torsion') torsion.open = true;
}
