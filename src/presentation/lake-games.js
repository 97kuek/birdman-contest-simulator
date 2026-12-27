import { seal } from './flight-seal.js';
import { lakeMatch, stampBook, stamps, albumFor, nextStamp, matchCall, turnGoal } from '../application/lake-games.js';
import { byId as $ } from './dom.js';
import './lake-games.css';

const inks = ['#007c83','#cc572d','#4455aa','#ae3772'];
function portrait(i) {
  return '<i aria-hidden="true" class="portrait" style="--team:'+inks[i]+'">'+(i+1)+'P</i>';
}


export function setupLakeGames(records, begin, leave, conditions) {
  const book = stampBook(() => localStorage, records);
  let match, names, fresh = [];
  const collection = $('stamp-book'), relay = $('relay'), roster = $('pilot-roster'), entry = $('relay-entry');
  const notice = $('new-stamp'), standings = $('standings'), leaveMatch = $('leave-match');
  let recent=[];
  $('stamps-open').onclick = notice.onclick = () => {
    $('stamp-count').textContent = book.owned.size + ' / ' + stamps.length;
    const next=nextStamp(book.owned,conditions());
    $('stamp-goal').textContent=next?'次の目標　'+next[1]+'　'+next[2]:
      book.owned.size===stamps.length?'全スタンプ達成！':'この条件のスタンプはすべて獲得！';
    const ordered=albumFor(conditions().activity);
    $('stamp-collection').replaceChildren(...ordered.map(([id,title,goal]) => {
      const item = document.createElement('li');
      item.classList.toggle('earned', book.owned.has(id));
      item.classList.toggle('new-seal',recent.includes(id));
      item.innerHTML = seal(id) + '<b>'+title+'</b><small>'+goal+'</small>';
      item.setAttribute('aria-label',title+' '+goal+(book.owned.has(id)?' 達成':' 未達成'));
      return item;
    }));
    recent=[];
    collection.showModal();
    collection.scrollTop=0;
  };

  for (let i=0; i<4; i++) {
    const row = document.createElement('label');
    row.style.color = inks[i];
    row.innerHTML = portrait(i)+'<input maxlength="8" autocomplete="off" aria-label="'+(i+1)+'人目の名前">';
    roster.append(row);
  }
  $('play-together').onclick = () => {
    const rings = conditions().activity === 'rings';
    entry.querySelector('p').textContent = rings ? 'ひとり1回、同じ風で得点勝負！' : 'ひとり1回、同じ風で飛距離勝負！';
    $('relay-conditions').textContent = (rings?'輪くぐり　':'距離飛行　') + $('aircraft-name').textContent + '　' +
      $('difficulty').selectedOptions[0].textContent.split('　')[0] + '・' + $('wind-summary').querySelector('span:not([hidden])').textContent;
    relay.showModal();
  };
  function start() {
    match = lakeMatch(names,conditions().activity==='rings');
    begin();
  }
  $('relay-start').onclick = event => {
    const button = event.target.closest('button');
    if (!button || $('launch').dataset.ready !== 'true') return;
    names = [...roster.querySelectorAll('input')].slice(0,Number(button.value)).map(field => field.value);
    relay.close();
    start();
  };
  const sync = () => { $('play-together').disabled = $('launch').dataset.ready !== 'true'; };
  new MutationObserver(sync).observe($('launch'), {attributes:true,attributeFilter:['data-ready']});
  sync();

  function end() {
    match = null;
    names = null;
    for (const field of roster.querySelectorAll('input')) field.value = '';
    leave();
  }
  leaveMatch.onclose = () => { if (leaveMatch.returnValue === 'leave') end(); };
  function showTable(pilot) {
    const rows = match.standings();
    const title = $('result-heading');
    const call = matchCall(pilot,rows.filter(p=>p.id!==pilot.id),match.format);
    standings.dataset.final = String(match.done);
    standings.dataset.lead = String(!!call.lead);
    if (match.done) {
      title.textContent = rows[0].place ? '最終順位' : '記録なし';
      $('record-board').hidden = true;
      $('record-board').dataset.reaction = 'podium';
    } else {
      const target = $('record-target');
      if (target && !match.rings) target.hidden = true;
      const last = pilot.mark;
      title.textContent = pilot.name + ' の記録';
      if (last != null) {
        $('record-official').hidden = !call.lead;
        $('record-official').textContent = call.text;
        if (call.lead) $('record-board').dataset.reaction = 'lead';
        $('record-detail').textContent = '';
      }
    }
    standings.hidden = !match.done && pilot.id===0;
    const heading = document.createElement('strong');
    heading.tabIndex = -1;
    heading.textContent = match.done ? title.textContent : '途中順位';
    standings.replaceChildren(heading, ...rows.filter(p=>match.done || p.mark!=null).map(p => {
      const row = document.createElement('div');
      row.dataset.place = p.place;
      row.dataset.rank = p.place;
      row.innerHTML = '<b></b><span></span><strong></strong>';
      row.querySelector('b').textContent = p.place ? p.place+'位' : '—';
      row.querySelector('span').textContent = p.name;
      row.querySelector('strong').textContent = match.format(p.mark);
      if (p.flight) {
        const detail=document.createElement('small');
        detail.textContent=p.flight;
        row.querySelector('strong').append(detail);
      }
      return row;
    }));
    $('retry').textContent = match.done ? 'もう一度対戦' : '次は ' + match.current.name;
    $('return-to-setup').textContent = '対戦を終了';
    $('comparison').classList.add('match');
    for (const id of ['result-ranking','share-result','redesign','result-replay']) if ($(id)) $(id).hidden = true;

  }
  return {
    get match() { return match; },
    retry() {
      if (match.done) return start();
      begin();
    },
    exit() {
      if (!match) return leave();
      if (match.done) return end();
      leaveMatch.returnValue = '';
      leaveMatch.showModal();
    },
    stage(stage, rival) {
      const turn = $('turn-name');
      const pilot = match?.current;
      turn.hidden = !(pilot || rival) || !(['align','countdown','flight'].includes(stage) || (rival && stage==='replay'));
      if (!turn.hidden) {
        turn.style.color = inks[pilot?.id ?? 0];
        const icon = pilot ? portrait(pilot.id) : '<i class="portrait ghost-mark" aria-hidden="true"></i>';
        turn.innerHTML = icon+'<div><b></b><small></small></div>';
        turn.querySelector('b').textContent = pilot
          ? (pilot.name===(pilot.id+1)+'P' ? 'あなたの番' : pilot.name)
          : rival.name;
        turn.querySelector('small').textContent = pilot
          ? turnGoal(match) || (match.rings ? '輪くぐり' : '距離飛行')
          : 'ゴースト　'+rival.score.toFixed(2)+' 秒';
      }
      if (stage === 'setup') {
        $('comparison').classList.remove('match');
        $('retry').textContent = '再挑戦';
        $('return-to-setup').textContent = '機体を変更';
      }
    },
    record(flight,trial,skills,gates) { fresh = book.record(flight,trial,skills,gates); },
    result(outcome) {
      $('record-board').hidden = false;
      notice.hidden = standings.hidden = true;
      if (match) {
        const pilot = match.submit(outcome.kind === 'scored' ? (outcome.score?.gates?.points ?? outcome.run.distance) : undefined);
        const gates=outcome.score?.gates;
        if (gates) pilot.flight=gates.passed+' / '+gates.total+'　'+Number(outcome.run.distance).toFixed(2)+' m';
        showTable(pilot);
      } else if (fresh.length && (outcome.kind === 'scored' || outcome.kind === 'trial')) {
        recent=[...new Set([...recent,...fresh])];
        const id = fresh.at(-1);
        notice.setAttribute('aria-label',fresh.map(key=>stamps.find(s=>s[0]===key)[1]).join('、')+'のスタンプ獲得。スタンプ帳を開く');
        notice.innerHTML = seal(id) + (fresh.length > 1 ? 'スタンプを'+fresh.length+'個獲得' : stamps.find(s=>s[0]===id)[1] + '　獲得');
        notice.hidden = false;
      }
      fresh = [];
    },
  };
}
