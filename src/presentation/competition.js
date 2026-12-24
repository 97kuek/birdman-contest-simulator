import { navigation } from '../domain/ren-practice.js';
import { leaderboard, RANKED_WIND, compareScores, scoreValue } from '../application/competition.js';
import { publicName } from '../domain/nickname.js';
import { courses, courseVersion } from '../domain/courses.js';
import { coursePicker } from './course-picker.js';
import { WEATHER } from '../domain/weather.js';
import { aircraftCards } from './aircraft-picker.js';
import { byId as $ } from './dom.js';

export function setupCompetition() {
  const scores = leaderboard(() => window.localStorage);
  const picker = coursePicker();
  const { progress } = picker;
  const clock = $('ring-hud');
  const date = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  let category, rings, powered, lastLeg, submission, revision = 0;
  function configure(session) {
    category = { aircraftId: session.aircraftId, weather: session.weather, rotorMode: session.launch.rotorMode };
    powered = session.aircraftId === 'ren';
    if (powered) category.courseId = progress.current.id;
    rings = false;
    picker.refresh(powered);
    $('ranking-class').textContent = aircraftCards[category.aircraftId].name +
      (powered ? '・' + progress.current.name : '') + '　' + WEATHER[category.weather].label;
    $('ranking-rule').textContent = (powered ? '全ての輪を順に通り、タイムを競います。' : '滑空距離を競います。') +
      '同じ機体・時間帯・難易度では毎回同じ風が吹きます。';
  }
  function display(rows, online) {
    $('local-ranking').setAttribute('aria-pressed', !online);
    $('online-ranking').setAttribute('aria-pressed', online);
    $('ranking-empty').hidden = rows.length > 0;
    $('ranking-list').replaceChildren(...rows.map(row => {
      const li = document.createElement('li');
      const place = document.createElement('b'), value = document.createElement('strong');
      const when = document.createElement('small');
      place.textContent = 1 + rows.filter(other => compareScores(other, row) < 0).length + '位';
      value.textContent = (scoreValue(row) / 100).toFixed(2) + (powered ? ' 秒' : ' m');
      when.textContent = online ? (row.nickname || '匿名') + (row.mine ? '（自分）' : '') : date.format(row.time);
      when.title = date.format(row.time);
      li.append(place, value, when);
      return li;
    }));
  }
  function status(message = '') {
    $('ranking-status').textContent = message;
    $('ranking-status').hidden = !message;
  }
  async function show(event) {
    const current = ++revision;
    const offer = event.currentTarget === $('result-ranking') && submission;
    const submit = $('submit-ranking');
    const label = $('pilot-name-label'), input = $('pilot-name');
    label.hidden = submit.hidden = $('ranking-tabs').hidden = true;
    status();
    display(scores.read(category), false);
    $('ranking').showModal();
    const url = new URL('./api/ranking', document.baseURI);
    url.search = new URLSearchParams({ aircraft: category.aircraftId, weather: category.weather });
    if (powered) url.searchParams.set('course', category.courseId);
    async function request(nickname) {
      const response = await fetch(url, { signal: AbortSignal.timeout(6000), ...(nickname && {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ score: offer.score, nickname, version: courseVersion }),
      }) });
      if (response.status === 409) throw Error('taken');
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw Error('ranking');
      return response.json();
    }
    try {
      let { rows, nickname } = await request();
      if (current !== revision) return;
      $('ranking-tabs').hidden = false;
      display(rows, true);
      $('online-ranking').onclick = () => display(rows, true);
      $('local-ranking').onclick = () => display(scores.read(category), false);
      if (!offer || offer.sent) return;
      submit.hidden = submit.disabled = false;
      label.hidden = Boolean(nickname);
      input.value = '';
      if (!nickname) status('初回のみ設定。このブラウザでは同じ名前を使います。');
      submit.textContent = '今回の' + (offer.score / 100).toFixed(2) + (powered ? '秒' : ' m') + (nickname ? 'を「' + nickname + '」で公開' : 'を公開');
      submit.onclick = async () => {
        const name = nickname || publicName(input.value);
        if (!name) {
          status('名前は文字・数字・「_」「-」「・」の1〜12文字で入力してください。');
          input.focus();
          return;
        }
        submit.disabled = true;
        try {
          rows = (await request(name)).rows;
          offer.sent = true;
          if (current !== revision) return;
          label.hidden = submit.hidden = true;
          display(rows, true);
          status('自己ベストを公開しました。');
        } catch (error) {
          if (current !== revision) return;
          status(error.message === 'taken' ? '使用中の名前です。別の名前を入力してください。' : '送信できませんでした。端末の記録は残ります。');
          submit.disabled = false;
        }
      };
    } catch {
      if (current === revision) status('この端末の記録を表示しています。');
    }
  }
  $('show-ranking').onclick = $('result-ranking').onclick = show;
  return {
    configure,
    get course() { return progress.current; },
    advance() {
      if (progress.current.id === courses.length) return false;
      progress.choose(progress.current.id + 1);
      return true;
    },
    begin(session) {
      rings = powered;
      submission = null;
      lastLeg = 0;
      session.prepareAttempt(RANKED_WIND);
    },
    get rings() { return rings; },
    get courseSelected() { return powered; },
    stage(stage) {
      // Wait for the first airborne sample, including its actual launch offset.
      clock.hidden = true;
      if (stage === 'setup') submission = null;
    },
    update(sample) {
      const { courseLeg, right = 0, groundSpeed = 7.4 } = sample;
      const flightRings = progress.current.gates;
      if (courseLeg > lastLeg) {
        const gate = flightRings[courseLeg-1];
        const side = Math.max(-.75,Math.min(.75,(gate.right-right)/gate.radius));
        document.dispatchEvent(new CustomEvent('ring-pass', {detail:{speed:groundSpeed,side}}));
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
          clock.animate([{ backgroundColor: '#108175' },{ backgroundColor: 'transparent' }], {duration: 620});
        }
      }
      lastLeg = courseLeg;
      const target = navigation(sample);
      if (!target) return;
      if (clock.hidden) clock.hidden = false;
      const steer = target.turn ? (target.turn > 0 ? '→ ' : '← ')
        : target.climb ? (target.climb > 0 ? '↑ ' : '↓ ') : '';
      const step = target.number + '/' + flightRings.length;
      const range = steer + Math.round(target.metres) + ' m';
      if ($('ring-next').textContent !== step) $('ring-next').textContent = step;
      if ($('ring-metres').textContent !== range) $('ring-metres').textContent = range;
      clock.style.setProperty('--progress', target.progress);
    },
    record(score, direction) {
      submission = { score: Math.round(score * 100), sent: false };
      return scores.add(category, score, direction);
    },
    result(kind, frame) {
      const button = $('next-course');
      button.hidden = kind !== 'rings';
      $('retry').classList.toggle('primary', button.hidden);
      if (!button.hidden) {
        progress.finish(frame.centers);
        const next = courses[progress.current.id];
        button.textContent = next ? '次のコースへ' : 'コース一覧';
        if (progress.cleared === courses.length) $('result-heading').textContent = '全コース完走！';
      }
      const visible = kind === 'rings' || (kind === 'scored' && !powered);
      $('result-ranking').hidden = !visible;

    },
  };
}
