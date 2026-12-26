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

function scoredBoard(run, score) {
  const cm = toCm(Number(score.metres));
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
  const custom = run.aircraftId === 'custom';
  const trial = score.trial;
  const sameWin = trial?.improvement > 0;
  const milestone = official || (!custom && [GLIDER_RECORDS.allTime,GLIDER_RECORDS.winner2026].includes(cm));
  const award = custom ? designResult(run,score) : gliderComparison(score,cm);
  const close = landingBeat(score,false,false).close;
  // One target and one comparison. Detailed coaching belongs in replay.
  const target = milestone ? '' : sameWin ? '同じ設計で +' + metres(trial.improvement) :
    score.gain ? '自己ベストから +' + metres(score.gain) :
    close ? '自己ベストまであと ' + metres(score.best-cm) :
    nextTarget(cm,score.best,custom);
  let detail = [WEATHER[run.weather].label, personal[score.personal]].filter(Boolean).join(' ／ ');
  if (score.review || trial) {
    if (trial?.delta && !sameWin && trial.change != null)
      detail = trial.delta.text + '　前回比 ' + (trial.change>0?'+':'') + metres(trial.change);
    else if ((updated && score.change === score.gain) || sameWin) detail = WEATHER[run.weather].label;
    else if (change) detail = score.personal === 'below' && !target.startsWith('自己ベスト')
      ? change + '　自己ベスト ' + metres(score.best) : change;
    else if (score.personal === 'below') detail = '自己ベスト ' + metres(score.best);
  }
  return {
    title: official === 'allTime' ? '歴代最高記録超え！' :
      official === 'winner2026' ? '優勝記録超え！' : updated ? '自己ベスト更新！' : sameWin ? 'この設計のベスト更新！' : 'ただ今の記録',
    value: score.metres,
    detail, close,
    target: !score.review && !trial && (award.includes('まであと') || detail.includes('まであと')) ? '' : target,
    award: milestone || (!score.review && !trial) ? award : '',
    highlight: official || (updated || sameWin ? 'personal' : ''),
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
  $('record-board').dataset.reaction = !scored ? '' : board.close ? 'close' :
    Number(board.value) < 80 && !board.highlight ? 'short' : '';
  $('record-board').dataset.highlight = board.highlight ?? '';
  $('result-heading').textContent = board.title;
  $('result-score').hidden = board.value == null;
  $('result-value').textContent = board.value ?? '';
  $('result-unit').textContent = scored ? 'm' : '秒';
  $('result-unit').hidden = !scored && outcome.kind !== 'rings';
  $('record-detail').textContent = outcome.replayAvailable === false ? board.detail + ' ／ リプレイの保存対象外' : board.detail;
  $('record-official').textContent = board.award ?? '';
  $('record-official').hidden = !board.award;
  const target = $('record-target');
  if (target) {
    target.textContent = board.target ?? '';
    target.hidden = !board.target;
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
