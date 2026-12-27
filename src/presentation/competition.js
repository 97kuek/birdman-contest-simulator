import { dailyCourse, glideVersion } from '../domain/glide-rings.js';
import { raceSplits } from '../application/race-splits.js';
import { raceHud } from './race-hud.js';
import { leaderboard, RANKED_WIND, compareScores, rankingMark, scoreValue } from '../application/competition.js';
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
  const splits = raceSplits(() => window.localStorage);
  const hud = raceHud(splits);
  const date = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  let category, rings, powered, glide, submission, revision = 0;
  function configure(session,daily) {
    glide = session.activity === 'rings' && session.aircraftId !== 'ren';
    category = { activity:session.activity, aircraftId: session.aircraftId, weather: session.weather, rotorMode: session.launch.rotorMode };
    if (glide) setDay(daily ?? dailyCourse(session.weather));
    powered = session.aircraftId === 'ren';
    if (powered) category.courseId = progress.current.id;
    rings = false;
    picker.refresh(powered);
    updateHeading();
  }
  function setDay({date,wind}) {
    category.date=date;
    category.wind=wind;
  }
  function updateHeading() {
    const level = {easy:'初級',normal:'中級',hard:'上級'}[category.weather.split('-')[1]];
    const name = glide ? category.date.slice(5).replace('-','/')+'　輪くぐり' : '距離飛行';
    $('ranking-class').textContent = powered ? aircraftCards.ren.name+'・'+progress.current.name+'　'+WEATHER[category.weather].label :
      (category.aircraftId === 'custom' ? '自作機　' : '') + name + '　' + level;
  }
  function display(rows, online) {
    $('ranking-empty').hidden = rows.length > 0;
    $('ranking-caption').textContent = online ? '最初の記録を待っています' : 'ランキングを取得できませんでした';
    $('ranking-list').replaceChildren(...rows.map(row => {
      const li = document.createElement('li');
      const place = document.createElement('b'), value = document.createElement('strong');
      const pilot = document.createElement('span'), unit = document.createElement('small');
      const rank = 1 + rows.filter(other => compareScores(other,row) < 0).length;
      li.dataset.rank = rank;
      place.textContent = rank + '位';
      pilot.textContent = online ? row.nickname || '匿名' : date.format(row.time);
      if (row.mine) {
        const mine = document.createElement('small');
        mine.textContent = '自分';
        pilot.append(mine);
      }
      pilot.title = date.format(row.time);
      value.textContent = glide ? row.points : (scoreValue(row)/100).toFixed(2);
      unit.textContent = glide ? '点' : powered ? '秒' : 'm';
      value.append(unit);
      li.append(place,pilot,value);
      return li;
    }));
  }
  function status(message = '') {
    $('ranking-status').textContent = message;
    $('ranking-status').hidden = !message;
  }
  async function show(source) {
    if (glide && source === $('show-ranking')) {
      setDay(dailyCourse(category.weather));
      updateHeading();
    }
    const current = ++revision;
    const offer = source === $('result-ranking') && submission;
    const retry = $('ranking-retry');
    retry.hidden = true;
    retry.onclick = null;
    const submit = $('submit-ranking');
    const label = $('pilot-name-label'), input = $('pilot-name');
    const form = $('publish-score');
    label.hidden = form.hidden = $('ranking-empty').hidden = true;
    $('ranking-list').replaceChildren();
    form.onsubmit = null;
    status('読み込み中…');
    if (!$('ranking').open) $('ranking').showModal();
    if (category.aircraftId === 'custom') {
      const entries = scores.read(category);
      display(entries,false);
      $('ranking-caption').textContent = '最初の記録を待っています';
      status('この端末の自作機');
      return;
    }
    const url = new URL('./api/ranking', document.baseURI);
    url.search = new URLSearchParams({ aircraft: category.aircraftId, weather: category.weather });
    if (glide) {
      url.searchParams.set('mode','rings');
      url.searchParams.set('date',category.date);
      url.searchParams.set('wind',category.wind);
    }
    if (powered) url.searchParams.set('course', category.courseId);
    async function request(nickname) {
      const response = await fetch(url, { signal: AbortSignal.timeout(6000), ...(nickname && {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ score: offer.score, nickname, version: glide ? glideVersion : courseVersion }),
      }) });
      if (response.status === 410) throw Error('expired');
      if (response.status === 409) throw Error('taken');
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw Error('ranking');
      return response.json();
    }
    try {
      let { rows, nickname } = await request();
      if (current !== revision) return;
      status();
      display(rows,true);
      if (!offer || offer.sent) return;
      form.hidden = submit.disabled = false;
      input.value = '';
      const distance = glide ? offer.score + ' 点' : (offer.score/100).toFixed(2) + (powered ? ' 秒' : ' m');
      submit.textContent = nickname ? nickname + ' で ' + distance + ' を公開' : distance + ' をランキングに載せる';
      form.onsubmit = async e => {
        e.preventDefault();
        if (submit.disabled) return;
        if (!nickname && label.hidden) {
          label.hidden = false;
          submit.textContent = '公開する';
          input.focus();
          return;
        }
        const name = nickname || publicName(input.value);
        if (!name) {
          status('名前は文字・数字・「_」「-」「・」の1〜12文字で入力してください。');
          input.focus();
          return;
        }
        status();
        submit.disabled = true;
        try {
          rows = (await request(name)).rows;
          offer.sent = true;
          if (current !== revision) return;
          form.hidden = true;
          display(rows, true);
          if (!rows.some(row => row.mine)) status('記録を送信しました');
        } catch (error) {
          if (current !== revision) return;
          if (error.message==='expired') { form.hidden=true; status('この日の受付は終了しました'); return; }
          status(error.message === 'taken' ? '使用中の名前です。別の名前を入力してください。' : '送信できませんでした。端末の記録は残ります。');
          submit.disabled = false;
        }
      };
    } catch {
      if (current !== revision) return;
      const local = scores.read(category);
      display(local,false);
      status(local.length ? '端末の記録を表示中' : '');
      retry.hidden = false;
      retry.onclick = () => show(source);
    }
  }
  $('ranking').onclose = () => { revision++; };
  $('show-ranking').onclick = $('result-ranking').onclick = event => show(event.currentTarget);
  return {
    configure,
    get course() { return progress.current; },
    advance() {
      if (progress.current.id === courses.length) return false;
      progress.choose(progress.current.id + 1);
      return true;
    },
    begin(session, wind = RANKED_WIND) {
      rings = powered;
      submission = null;
      if (rings) hud.begin(progress.current, category);
      session.prepareAttempt(wind);
    },
    get rings() { return rings; },
    get courseSelected() { return powered; },
    stage(stage) {
      // Wait for the first airborne sample, including its actual launch offset.
      hud.stage(stage,powered);
      if (stage === 'setup') submission = null;
    },
    update: hud.update,
    finish(sample) {
      const delta = splits.delta(sample.courseLeg, sample.courseTime);
      splits.save(sample);
      return delta;
    },
    record(score, direction) {
      if (glide && !score) return;
      if (category.aircraftId === 'custom') return scores.add(category,score,direction);
      submission = { score: rankingMark(category, score), sent: false };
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
      $('result-ranking').hidden = !visible || category.aircraftId === 'custom';

    },
  };
}
