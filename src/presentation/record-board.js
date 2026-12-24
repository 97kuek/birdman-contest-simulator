import { GLIDER_RECORDS } from '../application/flight-records.js';
import { aircraftCards } from './aircraft-picker.js';
import { WEATHER } from '../domain/weather.js';
import { byId as $ } from './dom.js';

const metres = cm => (cm / 100).toFixed(2) + ' m';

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

function scoredBoard(run, score) {
  const cm = Math.round(Number(score.metres) * 100);
  const official = score.official;
  const updated = score.personal === 'improved';
  const personal = {
    first: '初記録',
    improved: official ? '自己ベスト更新' : '',
    tied: '自己ベストタイ',
    below: '自己ベスト ' + metres(score.best) + ' まであと ' + metres(score.best - cm),
  };
  return {
    title: official === 'allTime' ? '歴代最高記録超え！' :
      official === 'winner2026' ? '優勝記録超え！' : updated ? '自己ベスト更新！' : 'ただ今の記録',
    value: score.metres,
    detail: [WEATHER[run.weather].label, personal[score.personal]].filter(Boolean).join(' ／ '),
    award: gliderComparison(score, cm),
    highlight: official || (updated ? 'personal' : ''),
  };
}

function resultBoard({ kind, run, score, frame, side }) {
  if (kind === 'scored') return scoredBoard(run, score);
  if (kind === 'rings') return {
    title: frame.course.name + ' 完走！', value: (Math.round(frame.seconds * 100) / 100).toFixed(2),
    detail: '中心通過 ' + frame.centers + ' / ' + frame.total + (frame.centers === frame.total ? '　★ 全て中心' : ''), highlight: 'personal',
  };
  if (kind === 'miss') return {
    title: frame.side ? (frame.count + 1) + '番の輪の' + frame.side + 'を通過' : '着水',
    value: frame.count + ' / ' + frame.total,
    detail: frame.course.hint,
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
  $('record-board').dataset.highlight = board.highlight ?? '';
  $('result-heading').textContent = board.title;
  $('result-score').hidden = board.value == null;
  $('result-value').textContent = board.value ?? '';
  $('result-unit').textContent = scored ? 'm' : '秒';
  $('result-unit').hidden = !scored && outcome.kind !== 'rings';
  $('record-detail').textContent = outcome.replayAvailable === false ? board.detail + ' ／ リプレイの保存対象外' : board.detail;
  $('record-official').textContent = board.award ?? '';
  $('record-official').hidden = !board.award;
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
    : '聯で「' + outcome.frame.course.name + '」を ' + board.value + ' 秒で完走しました！';
  share.dataset.text = result + ' #鳥人間コンテストシミュレーター';
  share.onclick = () => shareFlight(share.dataset.text);
}

async function shareFlight(text) {
  const url = 'https://birdman-simulator.pages.dev/';
  if (navigator.share) {
    try {
      await navigator.share({ title: '鳥人間コンテストシミュレーター', text, url });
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
