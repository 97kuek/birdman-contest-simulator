import { controlSummary } from '../application/glide-review.js';
import { metres, toCm } from '../application/marks.js';
import { centerSeconds, missSeconds } from '../domain/ring-race.js';
import { GLIDER_RECORDS } from '../application/flight-records.js';
import { landingBeat } from '../application/lake-games.js';
import { aircraftCards } from './aircraft-picker.js';
import { WEATHER } from '../domain/weather.js';
import { byId as $ } from './dom.js';


// Compare integer centimetres so a tie never yields a zero-distance goal.
export function nextTarget(cm, best, custom) {
  const next = (Math.floor(cm/10000)+1)*10000;
  const goals = [[next,next/100+' m'],[best,'自己ベスト']];
  if (!custom) goals.push([GLIDER_RECORDS.winner2026,'優勝記録'],[GLIDER_RECORDS.allTime,'歴代最高']);
  const [goal,label] = goals.filter(([n])=>n>cm).sort(([a],[b])=>a-b)[0];
  return label+'まであと '+metres(goal-cm);
}

function gliderComparison(score, cm) {
  const { winner2026, allTime } = GLIDER_RECORDS;
  if (score.official === 'allTime') return '滑空機部門 歴代最高 ' + metres(allTime) + ' を突破';
  if (cm === allTime) return '滑空機部門 歴代最高記録タイ';
  if (cm === winner2026) return '2026年優勝記録タイ';

  const winner = '2026年優勝記録 ' + metres(winner2026);
  if (score.personal === 'below') return score.official ? winner + ' を突破' : '';
  if (score.official) return winner + ' ／ 歴代最高まであと ' + metres(allTime - cm);
  return winner + ' まであと ' + metres(winner2026 - cm);
}

function designResult({ pitchAtTwoSeconds:pitch, stallAt }, score) {
  const parts = [];
  if (Number.isFinite(stallAt)) {
    parts.push('離台' + stallAt.toFixed(1) + '秒後 失速域に進入');
  } else if (Number.isFinite(pitch)) {
    const angle = Math.abs(pitch).toFixed(1);
    parts.push('離台2秒後 ' + (angle==='0.0' ? '水平' : (pitch<0?'機首下げ ':'機首上げ ') + angle + '°'));
  }
  if (score.change != null) parts.push('前回比 ' + (score.change>0?'+':'') + metres(score.change));
  return parts.join(' ／ ') || '自作機';
}

export function pilotHint(note, mode) {
  if (mode === 'keys') return note;
  const tilt = mode === 'tilt';
  return note.replace(/[↑↓←→]を早めに離そう/, tilt ? '傾きを早めに戻そう' : '指を早めに離そう')
    .replace('↑で少し下げよう', tilt ? '少し奥に傾けよう' : '少し上にスワイプ')
    .replace('↓で機首を少し上げよう', tilt ? '少し手前に傾けよう' : '少し下にスワイプ')
    .replace('↓を短く入れて機首を少し上げよう', tilt ? '少し手前に傾けよう' : '下に短くスワイプ');
}

function inputMode() {
  const mobile = globalThis.matchMedia?.('(any-pointer: coarse) and (max-width: 1000px)').matches;
  return mobile ? ($('input-mode')?.value ?? 'touch') : 'keys';
}

const one = n => n.toFixed(1);

const INPUT_WORDS = {
  keys: { pull: '↓', push: '↑' },
  touch: { pull: '下スワイプ', push: '上スワイプ' },
  tilt: { pull: '手前への傾き', push: '奥への傾き' },
};
const ACTIONS = {
  'pull-short': { keys: '↓を短く入れよう', touch: '下へ短くスワイプ', tilt: '少し手前に傾けよう' },
  'pull-earlier': { keys: '↓を少し早めに短く', touch: '少し早めに下へスワイプ', tilt: '少し早めに手前へ傾けよう' },
  'release-pull': { keys: '↓を早めに離そう', touch: '指を早めに離そう', tilt: '傾きを早めに戻そう' },
  'release-push': { keys: '↑を早めに離そう', touch: '指を早めに離そう', tilt: '傾きを早めに戻そう' },
  'push-small': { keys: '↑で少し下げよう', touch: '少し上へスワイプ', tilt: '少し奥に傾けよう' },
  rudder: { keys: '←→で早めに当て舵', touch: '左右スワイプで早めに当て舵', tilt: '左右の傾きで早めに当て舵' },
  'hold-small': { keys: '入力は小さく', touch: '入力は小さく', tilt: '入力は小さく' },
};

export function momentPlace(m) {
  return m.distance >= 5 ? Math.round(m.distance) + ' m地点' : '離台 ' + one(m.t) + ' 秒';
}

// Phrases are kept whole so Japanese lines break between them.
export function momentLines(m, mode = 'keys', withNext = true) {
  const key = INPUT_WORDS[mode] ? mode : 'keys';
  const words = INPUT_WORDS[key];
  const what = m.what.replace(/\{(pull|push)\}/g, (_, w) => words[w]);
  const head = [momentPlace(m) + '・高さ ' + one(m.height) + ' m', what.replaceAll(' m/s',' m/s')];
  const compare = m.compare ? one(m.compare.t) + ' 秒時点で前回より ' + one(Math.abs(m.compare.diff)) + (m.compare.diff>0?' m 低い':' m 高い') : null;
  const act = ACTIONS[m.act]?.[key];
  const next = withNext && act ? [m.tag, m.when, act].filter(Boolean) : null;
  const aria = [head.join('　'), compare, next?.join(' ')].filter(Boolean).join('。') + '。押すと少し前からリプレイ';
  return { head, compare, next, aria, chip: momentPlace(m) + ' ' + m.label };
}

const canBuild = el => typeof el?.replaceChildren === 'function' && typeof globalThis.document?.createElement === 'function';
function phrase(text, className) {
  const span = document.createElement('span');
  if (className) span.className = className;
  span.textContent = text;
  return span;
}

// Separate phrases at full-width spaces so a line never breaks inside one.
function setPhrases(el, text) {
  el.textContent = text;
  if (!canBuild(el) || !text.includes('　')) return;
  const nodes = [];
  text.split('　').forEach((part, i) => {
    if (i) nodes.push('　');
    const span = phrase(part);
    span.style.display = 'inline-block';
    span.style.maxWidth = '100%';
    nodes.push(span);
  });
  el.replaceChildren(...nodes);
}

function showMoment(outcome, mode, withNext) {
  const box = $('record-moment');
  if (!box) return false;
  const m = outcome.kind === 'scored' && outcome.replayAvailable !== false ? outcome.moment : null;
  box.hidden = !m;
  box.onclick = null;
  if (!m) {
    box.textContent = '';
    return false;
  }
  const lines = momentLines(m, mode, withNext);
  const play = typeof outcome.playMoment === 'function';
  box.dataset.tone = m.tone;
  box.disabled = !play;
  box.textContent = [lines.head.join('　'), lines.compare, lines.next?.join(' ')].filter(Boolean).join('\n');
  box.setAttribute?.('aria-label', play ? lines.aria : lines.aria.replace(/。押すと.*$/, ''));
  if (play) box.onclick = () => outcome.playMoment(m);
  if (!canBuild(box)) return true;
  const line = (className, parts) => {
    const row = phrase('', 'moment-line ' + className);
    row.replaceChildren(...parts);
    return row;
  };
  const text = phrase('', 'moment-text');
  text.replaceChildren(
    line('moment-head', [phrase(lines.head[0], 'moment-where'), phrase(lines.head[1])]),
    ...(lines.compare ? [line('moment-compare', [phrase(lines.compare)])] : []),
    ...(lines.next ? [line('moment-next', [phrase(lines.next[0], 'moment-tag'), ...lines.next.slice(1).map(p => phrase(p))])] : []),
  );
  const parts = [text];
  if (play) {
    const go = phrase('▶ 見る', 'moment-play');
    go.setAttribute('aria-hidden', 'true');
    parts.push(go);
  }
  box.replaceChildren(...parts);
  return true;
}

function scoredBoard(run, score) {
  const mode = inputMode();
  const cm = Math.round(Number(score.metres) * 100);
  const official = score.official;
  const updated = score.personal === 'improved';
  const personal = {
    first: '初記録',
    improved: official ? '自己ベスト更新' : '',
    tied: '自己ベストタイ',
    below: '自己ベスト ' + metres(score.best) + ' まであと ' + metres(score.best - cm),
  };
  const change = score.change == null ? '' : score.change === 0 ? '前回と同じ' :
    '前回比 ' + (score.change > 0 ? '+' : '−') + metres(Math.abs(score.change));
  const award = run.aircraftId === 'custom' ? designResult(run,score) : gliderComparison(score,cm);
  const comparison = score.review && change;
  const trial=score.trial;
  const sameWin=trial?.improvement>0;
  const previous=trial?.delta && !sameWin && trial.change!=null ?
    trial.delta.text+'　前回比 '+(trial.change>0?'+':'')+metres(trial.change) : null;
  const highlight=updated || score.personal==='first';
  const praise=score.praise;
  // The pilot line says whether the flight was hands-off and gives one point:
  // what worked, or what to change. Design advice stays for hands-off trials.
  const debrief=score.skills?.debrief;
  const note=score.controlTip ? debrief || score.note :
    trial?.fix && !score.skills?.manual ? trial.fix : debrief || (highlight && praise ? praise : score.note);
  const milestone = official || (run.aircraftId!=='custom' && (cm === GLIDER_RECORDS.allTime || cm === GLIDER_RECORDS.winner2026));
  return {
    title: official === 'allTime' ? '歴代最高記録超え！' :
      official === 'winner2026' ? '優勝記録超え！' : updated ? '自己ベスト更新！' : sameWin ? 'この設計のベスト更新！' : 'ただ今の記録',
    value: score.metres,
    detail: previous || (trial && controlSummary(score.skills)) || (comparison ? (updated ? change : [change, '自己ベスト ' + metres(score.best)].join('　')) :
      [WEATHER[run.weather].label, personal[score.personal]].filter(Boolean).join(' ／ ')),
    award: note && !milestone ? pilotHint(note,mode) : award,
    highlight: official || (updated || sameWin ? 'personal' : ''),
    // A generic pilot tip gives way to the decisive scene. Design fixes stay.
    pilot: Boolean(note && !milestone),
    design: Boolean(note && note === trial?.fix),
  };
}

function resultBoard({ kind, run, score, frame, side }) {
  if (kind === 'scored') return scoredBoard(run, score);
  if (kind === 'rings') return {
    title: frame.course.name + ' 完走！', value: (Math.round(frame.seconds * 100) / 100).toFixed(2),
    detail: frame.centers === frame.total ? '★ 全て中心' : '通過 ' + frame.count + '/' + frame.total +
      '　中心 ' + frame.centers + '　ミス ' + (frame.missed ?? 0),
    award: frame.elapsed == null ? '' : '実測 ' + frame.elapsed.toFixed(2) + '秒' +
      (frame.centers ? ' − ' + frame.centers*centerSeconds + '秒' : '') + (frame.missed ? ' + ' + frame.missed*missSeconds + '秒' : '') +
      (frame.delta == null ? '' : frame.delta < -.005 ? '　自己ベスト更新！' : '　自己比 +' + Math.max(0,frame.delta).toFixed(2) + '秒'),
    highlight: 'personal',
  };
  if (kind === 'miss') return {
    title: frame.side ? '通過数不足' : '着水',
    value: frame.count + ' / ' + frame.total,
    detail: frame.side ? '最後は' + frame.side + 'に外れました　' + frame.course.required + '個で完走' : frame.course.hint,
  };
  const wing = { left: '左主翼', right: '右主翼', both: '両翼' }[side];
  return {
    title: 'ただ今の記録',
    value: kind === 'disqualified' ? '失格' : '記録なし',
    detail: kind === 'structural-failure' ? wing + 'の桁が破断（推定）' :
      kind === 'platform-contact' ? 'プラットフォームに接触' : '飛行禁止区域侵入',
  };
}

export function showRecordBoard(outcome) {
  const scored = outcome.kind === 'scored';
  const board = resultBoard(outcome);
  $('record-board').dataset.outcome = outcome.kind;
  $('record-board').dataset.metres = scored ? board.value : '';
  const close = scored && landingBeat(outcome.score,false,false).close;
  $('record-board').dataset.reaction = !scored ? '' : close ? 'close' :
    Number(board.value) < 80 && !board.highlight ? 'short' : '';
  $('record-board').dataset.highlight = board.highlight ?? '';
  $('result-heading').textContent = board.title;
  $('result-score').hidden = board.value == null;
  $('result-value').textContent = board.value ?? '';
  $('result-unit').textContent = scored ? 'm' : '秒';
  $('result-unit').hidden = !scored && outcome.kind !== 'rings';
  $('record-detail').textContent = outcome.replayAvailable === false ? board.detail + ' ／ リプレイの保存対象外' : board.detail;
  setPhrases($('record-official'), board.award ?? '');
  $('record-official').hidden = !board.award;
  const target = $('record-target');
  if (target) {
    const cm = Math.round(Number(board.value)*100);
    const gain = scored && !outcome.score.official && outcome.score.gain;
    const improvement=outcome.score?.trial?.improvement;
    const goal = improvement>0 ? '同じ設計で +'+metres(improvement) : gain ? 'これまでの自己ベストから +'+metres(gain) :
      close ? '自己ベストまで あと '+metres(outcome.score.best-cm) :
      scored ? nextTarget(cm,outcome.score.best,outcome.run.aircraftId==='custom') : '';
    if (gain && !outcome.score.trial && outcome.score.change === gain && outcome.score.review && outcome.replayAvailable !== false)
      $('record-detail').textContent = WEATHER[outcome.run.weather].label;
    // Keep the existing detailed comparisons available to assistive technology.
    const duplicate = board.detail?.includes('まであと') || board.award?.includes('まであと');
    target.hidden = !scored || (!gain && !close && duplicate && !outcome.score.note && cm>=40000);
    target.textContent = target.hidden ? '' : goal;
    $('record-official').classList?.toggle('visually-hidden',!target.hidden && !outcome.score?.note && board.award?.includes('まであと'));
    if (!target.hidden && board.detail?.includes('まであと'))
      $('record-detail').textContent = $('record-detail').textContent.replace(/ まであと [0-9.]+ m/,'');
  }
  if (showMoment(outcome, inputMode(), !board.design) && board.pilot && !board.design) {
    $('record-official').hidden = true;
    $('record-official').textContent = '';
  }
  const canReplay = scored && outcome.replayAvailable !== false;
  $('result-replay').hidden = !canReplay;
  $('return-to-setup').hidden = false;
  const share = $('share-result');
  share.hidden = !scored && outcome.kind !== 'rings';
  share.onclick = null;
  delete share.dataset.text;
  if (share.hidden) return;
  const result = scored
    ? aircraftCards[outcome.run.aircraftId ?? 'ryukai'].name + 'で ' + board.value + ' m 飛びました！'
    : '聯で「' + outcome.frame.course.name + '」を完走！ 記録 ' + board.value + ' 秒';
  share.dataset.text = result + ' #びわ湖グライド';
  share.onclick = () => shareFlight(share.dataset.text);
}

async function shareFlight(text) {
  const url = 'https://birdman-simulator.pages.dev/';
  if (navigator.share) {
    try {
      await navigator.share({ title: 'びわ湖グライド', text, url });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  const field = $('share-copy'), copy = $('copy-result');
  field.value = text + '\n' + url;
  $('share-x').href = 'https://twitter.com/intent/tweet?' + new URLSearchParams({ text, url });
  $('share-line').href = 'https://line.me/R/share?text=' + encodeURIComponent(field.value);
  copy.textContent = 'コピー';
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      copy.textContent = 'コピーしました';
    } catch {
      field.select();
      copy.textContent = '選択した文をコピー';
    }
  };
  $('share-dialog').showModal();
}
