import { isPowered } from '../domain/aircraft-kind.js';
import { dailyCourse } from '../domain/glide-rings.js';
import { packTrial, ghostTrack, ghostPace, publicRate } from '../application/trial-ghost.js';
import { raceSplits } from '../application/race-splits.js';
import { raceHud } from './race-hud.js';
import { leaderboard, RANKED_WIND, compareScores, rankingMark, rankingRules, formatMark, scoreValue } from '../application/competition.js';
import { publicName } from '../domain/nickname.js';
import { trialClock, trialFor } from '../domain/time-trial.js';
import { WEATHER } from '../domain/weather.js';
import { aircraftCards } from './aircraft-picker.js';
import { byId as $ } from './dom.js';

export function setupCompetition(captions,challenge) {
  const scores = leaderboard(() => window.localStorage);
  const splits = raceSplits(() => window.localStorage);
  const hud = raceHud(splits,captions);
  const date = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  let rival;
  let category, rules, course, timed, powered, glide, submission, revision = 0;
  function configure(session,daily) {
    glide = session.activity === 'rings' && !isPowered(session.aircraftId);
    category = { activity:session.activity, aircraftId: session.aircraftId, weather: session.weather, rotorMode: session.launch.rotorMode };
    if (glide) setDay(daily ?? dailyCourse(session.weather));
    powered = isPowered(session.aircraftId);
    course=trialFor(session.weather);
    if (powered) category.courseId = course.id;
    rules = rankingRules(category);
    timed = false;
    rival = null;
    updateHeading();
  }
  function setDay({date,wind}) {
    category.date=date;
    category.wind=wind;
  }
  function updateHeading() {
    const level = {easy:'初級',normal:'中級',hard:'上級'}[category.weather.split('-')[1]];
    const name = glide ? category.date.slice(5).replace('-','/')+'　輪くぐり' : '距離飛行';
    $('ranking-class').textContent = powered ? aircraftCards[category.aircraftId].name+'・'+course.name+'　'+WEATHER[category.weather].label :
      (category.aircraftId === 'custom' ? '自作機　' : '') + name + '　' + level;
  }
  function display(rows, online, race) {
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
      value.textContent = formatMark(rules,scoreValue(row));
      unit.textContent = rules.suffix;
      value.append(unit);
      li.append(place,pilot,value);
      if(powered && online && row.ghost && !row.mine){
        const button=document.createElement('button');
        button.type='button';
        button.textContent='対戦';
        button.setAttribute('aria-label',row.nickname+'のゴーストと対戦');
        button.onclick=()=>race(row,button);
        li.append(button);
      }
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
    const consent=$('share-ghost');
    consent.checked=false;
    $('ghost-opt').hidden=!powered || !offer?.trace;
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
    if (powered) url.searchParams.set('mode','trial');
    if (glide) {
      url.searchParams.set('mode','rings');
      url.searchParams.set('date',category.date);
      url.searchParams.set('wind',category.wind);
    }
    let racing = false;
    async function race(row,button) {
      if (current!==revision || racing || (!form.hidden && submit.disabled)) return;
      if(source===$('show-ranking') && $('launch').dataset.ready!=='true'){
        status('機体と湖岸の準備ができたら対戦できます');
        return;
      }
      const ghostUrl=new URL(url);
      ghostUrl.searchParams.set('ghost',row.ghost);
      racing = button.disabled = true;
      button.setAttribute('aria-busy','true');
      button.textContent='準備中';
      status();
      try {
        const res=await fetch(ghostUrl,{signal:AbortSignal.timeout(6000)});
        if(!res.ok)throw Error();
        const data=await res.json(),at=ghostTrack(data,publicRate);
        if(!at || Math.round(data.score*100)!==row.cs)throw Error();
        if(current!==revision || !$('ranking').open)return;
        rival={at,name:row.nickname,score:data.score,pace:ghostPace(at,course,data.score,publicRate)};
        $('ranking').close();
        challenge();
      } catch {
        if(current===revision)status('ゴーストを読み込めませんでした');
      } finally {
        racing = button.disabled = false;
        button.removeAttribute('aria-busy');
        button.textContent='対戦';
      }
    }
    async function request(nickname) {
      const response = await fetch(url, { signal: AbortSignal.timeout(6000), ...(nickname && {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ score: offer.score, nickname, trace:consent.checked ? offer.trace : undefined, version: rules.version }),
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
      display(rows,true,race);
      if (!offer || offer.sent) return;
      form.hidden = submit.disabled = false;
      input.value = '';
      const distance = formatMark(rules,offer.score)+' '+rules.suffix;
      submit.textContent = nickname ? nickname + ' で ' + distance + ' を公開' : distance + ' をランキングに載せる';
      form.onsubmit = async e => {
        e.preventDefault();
        if (submit.disabled || racing) return;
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
          display(rows, true,race);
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
    get course() { return course; },
    begin(session, wind = RANKED_WIND) {
      timed = powered;
      submission = null;
      if (timed) hud.begin(course, category, rival);
      session.prepareAttempt(wind);
    },
    get timed() { return timed; },
    get courseSelected() { return powered; },
    stage(stage) {
      // Wait for the first airborne sample, including its actual launch offset.
      hud.stage(stage,powered);
      if (stage === 'setup') submission = null;
    },
    update: hud.update,
    get hasGhost() { return timed && (Boolean(rival) || splits.hasGhost); },
    ghostAt(sample) {
      if (timed && sample.courseLeg && sample.courseLeg<3 && sample.courseTime == null && !sample.courseMiss)
        return rival ? rival.at(trialClock(sample)) : splits.ghostAt(trialClock(sample));
    },
    get previousTrial() {return splits.previous;},
    finish(sample, samples) {
      const delta = splits.delta(sample.courseLeg, sample.courseTime);
      splits.save(sample, samples);
      if (submission && timed)
        submission.trace=packTrial(samples,sample.splits[0].elapsed,submission.score/100,publicRate);
      return delta;
    },
    get rival(){return rival;},
    record(score, direction) {
      if (glide && !score) return;
      if (category.aircraftId === 'custom') return scores.add(category,score,direction);
      submission = { score: rankingMark(category, score), sent: false };
      return scores.add(category, score, direction);
    },
    result(kind) {
      $('retry').classList.add('primary');
      const visible = kind === 'trial' || (kind === 'scored' && !powered);
      $('result-ranking').hidden = !visible || category.aircraftId === 'custom';

    },
  };
}
