import { metres } from '../application/marks.js';
import { seal } from './flight-seal.js';
import { lakeMatch, stampBook, stamps, nextStamp, matchCall, turnGoal } from '../application/lake-games.js';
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
    $('stamp-collection').replaceChildren(...stamps.map(([id,title,goal]) => {
      const item = document.createElement('li');
      item.classList.toggle('earned', book.owned.has(id));
      item.classList.toggle('new-seal',recent.includes(id));
      item.classList.toggle('next-seal',next?.[0]===id);
      item.innerHTML = seal(id) + '<b>'+title+'</b><small>'+goal+'</small>';
      item.setAttribute('aria-label',title+' '+goal+(book.owned.has(id)?' 達成':' 未達成'));
      return item;
    }));
    recent=[];
    collection.showModal();
  };

  for (let i=0; i<4; i++) {
    const row = document.createElement('label');
    row.style.color = inks[i];
    row.innerHTML = portrait(i)+'<input maxlength="8" autocomplete="off" aria-label="'+(i+1)+'人目の名前" placeholder="'+(i+1)+'P">';
    roster.append(row);
  }
  entry.onchange = () => {
    [...roster.children].forEach((row,i) => { row.hidden = i >= Number(entry.elements.count.value); });
  };
  entry.onchange();
  $('play-together').onclick = () => {
    $('relay-conditions').textContent = $('aircraft-name').textContent + '　' +
      $('difficulty').selectedOptions[0].textContent.split('　')[0] + '・' + $('wind-summary').querySelector('span:not([hidden])').textContent;
    relay.showModal();
  };
  function start() {
    match = lakeMatch(names);
    begin();
  }
  entry.onsubmit = e => {
    e.preventDefault();
    if ($('launch').dataset.ready !== 'true') return;
    names = [...roster.querySelectorAll('input')].slice(0,Number(entry.elements.count.value)).map(field => field.value);
    relay.close();
    start();
  };
  const sync = () => { $('play-together').disabled = $('launch').dataset.ready !== 'true'; };
  new MutationObserver(sync).observe($('launch'), {attributes:true,attributeFilter:['data-ready']});
  sync();

  function end() {
    match = null;
    names = null;
    entry.reset();
    entry.onchange();
    leave();
  }
  leaveMatch.onclose = () => { if (leaveMatch.returnValue === 'leave') end(); };
  function showTable(pilot) {
    const rows = match.standings();
    const title = $('result-heading');
    const call = matchCall(pilot,rows.filter(p=>p.id!==pilot.id));
    standings.dataset.final = String(match.done);
    standings.dataset.lead = String(!!call.lead);
    if (match.done) {
      title.textContent = rows[0].place ? '表彰式' : '全員 記録なし';
      $('record-board').hidden = true;
      $('record-board').dataset.reaction = 'podium';
    } else {
      const target = $('record-target');
      if (target) target.hidden = true;
      $('record-official').classList?.remove('visually-hidden');
      const last = pilot.marks.at(-1);
      title.textContent = pilot.name + ' の記録';
      if (last != null) {
        $('record-official').hidden = false;
        $('record-official').textContent = call.text;
        if (call.lead) $('record-board').dataset.reaction = 'lead';
        $('record-detail').textContent = pilot.marks.length + '本目';
      }
    }
    standings.hidden = false;
    const heading = document.createElement('strong');
    heading.tabIndex = -1;
    heading.textContent = match.done ? title.textContent : '途中順位';
    standings.replaceChildren(heading, ...rows.map(p => {
      const row = document.createElement('div');
      row.dataset.place = p.place;
      row.style.color = inks[p.id];
      row.innerHTML = portrait(p.id) + '<b></b><span></span><strong></strong>';
      row.querySelector('b').textContent = p.place ? p.place+'位' : '—';
      row.querySelector('span').textContent = p.name;
      row.querySelector('strong').textContent = metres(p.best);
      return row;
    }));
    if (match.done) {
      const last = document.createElement('small');
      last.textContent = (call.lead ? call.text + '　' : '') + pilot.name + ' の最終飛行　' + metres(pilot.marks.at(-1));
      standings.append(last);
    }
    $('retry').textContent = match.done ? 'もう一度対戦' : '次は ' + match.current.name;
    $('return-to-setup').textContent = '対戦を終了';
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
    stage(stage) {
      const turn = $('turn-name');
      turn.hidden = !match || stage !== 'align';
      if (!turn.hidden) {
        turn.style.color = inks[match.current.id];
        turn.dataset.final = String(match.round === 3);
        turn.innerHTML = portrait(match.current.id) + '<div><b></b><small></small></div>';
        turn.querySelector('b').textContent = match.current.name + '　' + (match.round===3?'最終飛行':match.round + '本目');
        turn.querySelector('small').textContent = turnGoal(match);
      }
      if (stage === 'setup') {
        $('retry').textContent = '再挑戦';
        $('return-to-setup').textContent = '機体を変更';
      }
    },
    record(flight,trial,skills) { fresh = book.record(flight,trial,skills); },
    result(outcome) {
      $('record-board').hidden = false;
      notice.hidden = standings.hidden = true;
      if (match) {
        const pilot = match.submit(outcome.kind === 'scored' ? outcome.run.distance : undefined);
        showTable(pilot);
      } else if (fresh.length && outcome.kind === 'scored') {
        recent=[...new Set([...recent,...fresh])];
        const id = fresh.at(-1);
        notice.setAttribute('aria-label',fresh.map(key=>stamps.find(s=>s[0]===key)[1]).join('、')+'のスタンプ獲得。スタンプ帳を開く');
        notice.innerHTML = seal(id) + stamps.find(s=>s[0]===id)[1] + '　スタンプ獲得' + (fresh.length > 1 ? ' ×'+fresh.length : '');
        notice.hidden = false;
      }
      fresh = [];
    },
  };
}
