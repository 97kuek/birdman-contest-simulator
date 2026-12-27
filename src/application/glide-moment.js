import { isPowered } from '../domain/aircraft-kind.js';
import { heldCommand } from '../domain/control-travel.js';
import { RADIANS_PER_DEGREE as rad } from '../domain/units.js';
import { flareWindow, pilotMarks } from './glide-skills.js';
import { toCm } from './marks.js';

// ---- One decisive scene from the recorded flight ----
// Texts state what was recorded in order (input, then response) and never
// claim the input caused it. Hands-off flights are never praised.
const LEAD = 2.5, LOW = 2.5, GAP = 1, LOSS_CM = 1000, HOLD = .3;
const one = n => (Math.round(n * 10) / 10).toFixed(1);

function heightAt(points, time) {
  if (!points?.length || time > points.at(-1)[0]) return null;
  let i = Math.min(Math.floor(time * 4), points.length - 1);
  while (i && points[i][0] > time) i--;
  while (points[i + 1]?.[0] <= time) i++;
  const [t, h] = points[i], next = points[i + 1];
  return next ? h + (next[1] - h) * Math.max(0, (time - t) / (next[0] - t)) : h;
}

const holds = (log, from, to, direction) => log.some(i =>
  Math.abs(i.direction) >= HOLD && Math.sign(i.direction) === direction && i.start < to && i.end > from);
const sampleAt = (samples, t) => samples.find(s => s.t >= t - 1e-6) ?? samples.at(-1);

function goodMoment(mark, s) {
  const v = Math.max(0, -s.verticalSpeed);
  switch (mark.id) {
    case 'clean': return { label: '立て直し', what: '{pull}のあと 降下 ' + one(mark.sink) + ' → ' + one(v) + ' m/s',
      when: '離台後すぐ', act: 'pull-short' };
    case 'steady': return { label: '安定巡航', what: '修正のあと ' + one(mark.seconds) + ' 秒 安定巡航',
      when: '安定したら', act: 'hold-small' };
    case 'crosswind': return { label: '当て舵', what: '当て舵のあと 横流れ ' + one(mark.from / rad) + ' → ' + one(mark.to / rad) + ' °/秒',
      when: '流され始めたら', act: 'rudder' };
    case 'stretch': return { label: '着水前の伸ばし', what: '{pull}のあと 沈下 ' + one(mark.from) + ' → ' + one(mark.to) + ' m/s',
      when: '水面が近づいたら', act: 'pull-short' };
  }
}

// run: a glider flight with samples and input logs. last: the previous trace
// at 4 Hz ([t, height, speed]); it has no distance, so the comparison uses the
// same elapsed time. cruise: design speed for the pilot marks.
export function decisiveMoment(run, { last, cruise } = {}) {
  const samples = run?.samples;
  if (!Array.isArray(samples) || samples.length < 3 || isPowered(run.aircraftId) || !(run.duration > 1) ||
      !samples.every(s => Number.isFinite(s?.t) && Number.isFinite(s.height))) return null;
  const inputs = Array.isArray(run.inputs) ? run.inputs : [];
  const turns = Array.isArray(run.turnInputs) ? run.turnInputs : [];
  const manual = [...inputs, ...turns].some(i => Math.abs(i.direction) > .05 && i.end > i.start);
  const read = Number.isFinite(cruise) ? pilotMarks(cruise) : null;
  const trace = Array.isArray(last?.points) && last.points.length > 1 ? last.points : null;
  const shorter = trace && toCm(run.distance) <= last.cm - LOSS_CM;
  const marks = [];
  let stall, stallStart, dive, timing, low, gap, gapStart;
  for (const s of samples) {
    if (s.bottomHeight>LOW || s.verticalSpeed>.15) timing=null;
    if (!timing && flareWindow(s,cruise)) timing=s;
    if (read) {
      const mark = read(s, heldCommand(inputs, s.t)?.direction ?? 0, heldCommand(turns, s.t)?.direction ?? 0);
      if (mark) marks.push(mark);
    }
    if (!(s.bottomHeight < LOW)) low = undefined;
    else low ??= s;
    if (s.t < .75) continue;
    if (!dive && s.pitch < -10 * rad && s.verticalSpeed < -1.5)
      dive = { s, push: holds(inputs, s.t - .6, s.t + .05, -1) };
    stallStart = s.stallExcess > 0 ? stallStart ?? s : undefined;
    if (!stall && stallStart && s.t - stallStart.t >= .5)
      stall = { s: stallStart, pull: holds(inputs, stallStart.t - 1, s.t, 1) };
    if (shorter && !gap && s.t >= 1) {
      const other = heightAt(trace, s.t);
      const diff = other == null ? null : s.height - other;
      if (diff == null || diff > -.1) gapStart = undefined;
      else if (diff <= -.3) gapStart ??= s;
      if (diff != null && diff <= -GAP) gap = { s, start: gapStart ?? s };
    }
  }

  const build = (s, tone, kind, data, from = s.t - LEAD) => {
    const other = trace ? heightAt(trace, s.t) : null;
    return { kind, tone, manual, t: s.t, from: Math.max(0, Math.min(from, run.duration - .5)),
      distance: s.tailDistance ?? s.distance ?? null, height: Math.max(0,s.bottomHeight ?? s.height),
      compare: other != null && Math.abs(other - s.height) >= .3 ? { t: s.t, diff: other-s.height } : null,
      tag: tone === 'good' ? '次も' : '次は', ...data };
  };

  const warnings = [];
  if (stall) warnings.push(build(stall.s, 'warn', 'stall', stall.pull
    ? { label: '失速域', what: '{pull}の直後に失速域へ', when: null, act: 'release-pull' }
    : { label: '失速域', what: '失速域に入った', when: '機首が上がったら', act: 'push-small' }));
  if (dive?.push) warnings.push(build(dive.s, 'warn', 'dive',
    { label: '大きな降下', what: '{push}入力中に機首が大きく下がった', when: null, act: 'release-push' }));
  if (warnings.length) return warnings.sort((a, b) => a.t - b.t)[0];

  if (gap) {
    const pulled = holds(inputs, gap.start.t, gap.s.t, 1);
    return build(gap.s, 'warn', 'gap', { label: '前回との差', what: '前回との差が開いた',
      when: pulled ? null : '高度が下がり始めたら', act: pulled ? 'pull-earlier' : 'pull-short' },
    Math.min(gap.s.t - LEAD, gap.start.t - 1));
  }

  const mark = manual ? marks.at(-1) : null;
  if (mark) {
    const s = sampleAt(samples, mark.t);
    return build(s, 'good', mark.id, goodMoment(mark, s), (mark.start ?? mark.t) - LEAD);
  }

  if (dive && !timing) return build(dive.s, 'warn', 'dive', { label: '大きな降下',
    what: '機首が下がり 降下 ' + one(-dive.s.verticalSpeed) + ' m/s', when: '離台後', act: 'pull-short' });

  if (timing && run.duration-timing.t<=4) low=timing;
  if (low && low.t >= .75 && low !== samples.at(-1)) {
    const pull = inputs.find(i => i.direction >= HOLD && i.end > low.t && i.start < run.duration);
    if (!pull) return build(low, 'info', 'final', { label: '着水前',
      what: '着水の' + one(run.duration - low.t) + '秒前　引き起こしなし', when: '水面が近づいたら', act: 'pull-short' }, low.t - 2);
    const s = sampleAt(samples, Math.max(low.t, pull.start)), end = samples.at(-1);
    return build(s, 'info', 'late', { label: '着水前',
      what: '着水前の{pull}　沈下 ' + one(Math.max(0, -s.verticalSpeed)) + ' → ' + one(Math.max(0, -end.verticalSpeed)) + ' m/s',
      when: '水面が近づいたら', act: 'pull-earlier' }, s.t - 2);
  }
  return null;
}
