import { trialClass } from '../application/design-trials.js';
import './design-library.css';
import { changedSettings, gliderFragment } from '../application/glider-plans.js';
import { trainerDesign } from '../domain/trainer.js';
import { aircraftProfile } from '../domain/aircraft-profiles.js';
import { designLoads } from '../domain/aircraft-dynamics.js';
import { WEATHER } from '../domain/weather-profiles.js';

function metrics(design,best,wind) {
  const profile=aircraftProfile('custom',design);
  const loads=designLoads(profile);
  return [
    ['自己ベスト',best==null?'未飛行':wind?best+'点':(best/100).toFixed(2)+' m'],
    ['全備重量',profile.mass.toFixed(1)+' kg'],
    ['機体重量',profile.emptyMass.toFixed(1)+' kg'],
    ['翼端たわみ',Math.round(loads.wing.leftTip*100)+' cm'],
    ['搭乗時重心',loads.cgPercent.toFixed(1)+'%'],
    ['失速速度目安',loads.stallSpeed.toFixed(1)+' m/s'],
  ];
}

export function designLibrary(plans,load) {
  const sheet=document.createElement('dialog');
  sheet.id='plan-sheet';
  sheet.className='workshop-sheet';
  sheet.setAttribute('aria-labelledby','plan-title');
  sheet.innerHTML=`
    <div class="dialog-top"><h2 id="plan-title">設計図</h2>
      <button aria-label="設計図を閉じる" data-close autofocus>×</button></div>
    <div class="plan-scroll">
    <details><summary>名前を付けて保存・共有</summary>
    <form>
      <input aria-label="機体名" placeholder="機体名" maxlength="24" required autocomplete="off">
      <button class="plan-save">保存</button>
      <button type="button" data-share>共有</button>
    </form>
    <input data-link type="url" aria-label="設計図のリンク" hidden readonly>
    </details>
    <div class="plan-compare"><label for="plan-list">比較する機体</label>
      <select id="plan-list"></select></div>
    <table><caption></caption>
      <thead><tr><th scope="col">項目</th><th scope="col">編集中</th><th scope="col"></th></tr></thead>
      <tbody></tbody>
    </table></div>
    <p role="status"></p><div class="plan-actions"><button data-remove>削除</button><button data-load>選んだ設計を開く</button></div>`;
  document.body.append(sheet);
  const find=selector=>sheet.querySelector(selector);
  const name=find('form input'), list=find('select'), link=find('[data-link]');
  const remove=find('[data-remove]'), message=find('[role=status]');
  const standard={name:'標準機',design:trainerDesign()};
  let draft,weather,wind,items,confirmRemove=false;
  const current=()=>items[list.selectedIndex];
  function render() {
    const selected=current();
    const saved=selected.design;
    const values=design=>metrics(design,plans.best(design,trialClass(weather,wind)),wind);
    const identical=gliderFragment(saved)===gliderFragment(draft);
    const right=identical?null:values(saved);
    const rows=values(draft).map(([label,value],i)=>[label,value,right?.[i][1]]);
    rows.splice(1,0,...changedSettings(draft,saved));
    find('thead th:last-child').hidden=identical;
    find('thead th:last-child').textContent=selected.trial?selected.name.split('　')[0]:selected.name;
    find('caption').textContent=WEATHER[weather].label+(wind?'　輪くぐり・風 '+wind:'');
    const body=find('tbody');
    body.replaceChildren();
    for(const [title,a,b] of rows) {
      const tr=body.insertRow();
      const th=document.createElement('th');
      th.scope='row';
      th.textContent=title;
      tr.append(th);
      tr.insertCell().textContent=a;
      if(identical) continue;
      tr.insertCell().textContent=b;
      if(a!==b) tr.className='plan-change';
    }
    const paint=body.insertRow();
    const paintLabel=document.createElement('th');
    paintLabel.scope='row';
    paintLabel.textContent='配色';
    paint.append(paintLabel);
    for (const d of identical?[draft]:[draft,saved]) {
      const cell=paint.insertCell();
      for (const color of Object.values(d.colors)) {
        const chip=document.createElement('i');
        chip.style.backgroundColor=color;
        cell.append(chip);
      }
    }
    remove.hidden=selected===standard || !!selected.trial;
    confirmRemove=false;
    remove.textContent='削除';
    find('[data-load]').hidden=identical;
    find('.plan-actions').hidden=identical && remove.hidden;
  }
  function refresh() {
    const code=gliderFragment(draft);
    const saved=plans.entries;
    const named=saved.find(entry=>gliderFragment(entry.design)===code);
    find('#plan-title').textContent=comparing?'設計を比較':named?'設計図　'+named.name:'設計図';
    items=[...prior,...saved];
    if(!items.some(item=>gliderFragment(item.design)===gliderFragment(standard.design)))items.push(standard);
    list.replaceChildren(...items.map((entry,i)=>new Option(entry.name,String(i))));
    // Compare a new revision with the most recent other design by default.
    const other=items.findIndex(entry=>gliderFragment(entry.design)!==code);
    find('.plan-compare').hidden=other<0 && items.length===1;
    list.selectedIndex=Math.max(0,other);
    render();
  }
  list.onchange=()=>{ message.textContent=''; render(); };
  find('[data-close]').onclick=()=>sheet.close();
  find('form').onsubmit=event=>{
    event.preventDefault();
    const result=plans.save(name.value,draft);
    if (result.error) { message.textContent=result.error; return; }
    name.value='';
    refresh();
    message.textContent=result.persisted?'「'+result.name+'」を保存しました':'このタブでのみ保存しました。共有からリンクを残せます';
  };
  find('[data-load]').onclick=()=>{
    const selected=current();
    sheet.close();
    load(selected.design);
  };
  remove.onclick=()=>{
    if (!confirmRemove) {
      confirmRemove=true;
      remove.textContent='削除する';
      message.textContent='「'+current().name+'」をこの端末から削除しますか？';
      return;
    }
    const persisted=plans.remove(current().name);
    refresh();
    message.textContent=persisted?'設計図を削除しました':'このタブからのみ削除しました';
  };
  find('[data-share]').onclick=async()=>{
    const url=location.origin+location.pathname+gliderFragment(draft);
    message.textContent='';
    if (navigator.share) {
      try {
        await navigator.share({title:'自作滑空機の設計図',url});
        return;
      } catch (e) { if(e.name==='AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      message.textContent='編集中の設計図のリンクをコピーしました';
    } catch {
      link.hidden=false;
      link.value=url;
      link.select();
      message.textContent='リンクをコピーしてください';
    }
  };
  let prior, comparing;
  return (values,conditions,previous=[],redesign=false,windNumber)=>{
    wind=windNumber;
    prior=previous;
    comparing=redesign;
    find('details').open=!redesign;
    draft=values;
    weather=conditions;
    message.textContent='';
    name.value='';
    link.hidden=true;
    refresh();
    sheet.showModal();
    find('.plan-scroll').scrollTop=0;
  };
}

export function preflightSheet(adjust,launch) {
  const sheet=document.createElement('dialog');
  sheet.className='workshop-sheet';
  sheet.id='plan-preflight';
  sheet.setAttribute('aria-labelledby','preflight-title');
  sheet.setAttribute('aria-describedby','preflight-advice');
  sheet.innerHTML=`
    <h2 id="preflight-title"></h2>
    <p id="preflight-advice"></p>
    <div class="plan-actions">
      <button data-launch>そのまま試す</button>
      <button data-adjust autofocus>調整する</button>
    </div>`;
  document.body.append(sheet);
  sheet.querySelector('[data-launch]').onclick=()=>{sheet.close();launch();};
  return ({key,title,detail})=>{
    sheet.querySelector('h2').textContent=title;
    sheet.querySelector('p').textContent=detail;
    const button=sheet.querySelector('[data-adjust]');
    button.textContent=key==='seat'?'搭乗位置を調整':key==='mount'?'主翼位置を調整':key==='designSpeed'?'設計速度を調整':'尾翼を調整';
    button.onclick=()=>{sheet.close();adjust(key,true);};
    sheet.showModal();
  };
}
