import { trialClass, trialMark } from '../application/design-trials.js';
import { trainerDesign, trainerSettings, wingRise } from '../domain/trainer.js';
import { aircraftProfile } from '../domain/aircraft-profiles.js';
import { designLoads } from '../domain/aircraft-dynamics.js';
import { trainerTrim, trainerTailTrim } from '../domain/trainer-trim.js';
import { byId as $ } from './dom.js';
import { designHandles } from './design-handles.js';
import { glideGuide } from './glide-guide.js';
import { designLibrary, preflightSheet } from './design-library.js';
import { preflightAdvice, designHint, readiness, designExamples, glideForecast, glideComparison, glideEnds } from './design-advice.js';
import { designDraft } from '../application/design-draft.js';
import { gliderFragment } from '../application/glider-plans.js';
import './designer.css';

const isTrim = key => key==='tailIncidence'||key==='designSpeed';
const isPosition = id => id==='seat' || id==='mount';
const focusFor = id => isTrim(id)?'trim':id==='incidence'?'section':
  ['angle','joint','wall'].includes(id)?'bend':trainerSettings[id].part;
const partLabels={wing:'主翼',body:'コックピット',tail:'尾翼'};
const labels={
  wing:{span:'翼幅',angle:'上反角',joint:'折れ点',incidence:'取付角',wall:'桁厚'},
  body:{seat:'搭乗位置',mount:'主翼位置',pilot:'体重'},
  tail:{tailIncidence:'取付角',designSpeed:'設計速度',tail:'尾翼幅',boom:'ブーム長'},
};
const icons = {
  back:'M15 5l-7 7 7 7', undo:'M8 4 3 9l5 5M4 9h10a6 6 0 0 1 0 12h-3',
  plus:'M4 12h16M12 4v16', minus:'M4 12h16', expand:'m6 9 6 6 6-6',
  flex:'M2 8q10 7 20 0M2 15h20',
  close:'M6 6l12 12M18 6 6 18',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
const fixed = (n,step) => n.toFixed(step===1?0:step>=.1?1:2);
const degrees = n => (n>0?'+':'')+n.toFixed(2)+'°';
const position = n => n===0?'標準':(n>0?'後ろ ':'前 ')+Math.abs(n);
const glideDistance = n => '1 m下がると約'+n.toFixed(1)+' m進む';

function balanceHint(profile,loads,trim,target) {
  if (loads.margin<=0) return profile.trainer.seat<=trainerSettings.seat.min ? '重心が後ろすぎます。主翼を尾翼側へ' : '重心が後ろすぎます。搭乗位置を前へ';
  if (loads.aftCgPercent>=loads.npPercent) return '体を最後まで引くと姿勢が不安定になります';
  const at=profile.trainer.designSpeed.toFixed(1)+' m/s';
  if (!trim) return at+' での滑空が難しい設計です';
  const mm=trim.bodyShift*1000;
  target ??= trainerTailTrim(profile);
  if (target.incidence===profile.trainer.tailIncidence) return target.stable
    ? at+'・中央で釣り合う' : at+' では揺れが収まりません';
  const pitch=mm>0?'機首下げ':'機首上げ';
  if (!trim.reachable) return pitch+'が強く、'+at+' では体重移動の範囲外';
  return at+' で腰を'+(mm>0?'後ろ':'前')+'へ約'+Math.max(1,Math.round(Math.abs(mm)))+' mm';
}

// Draws the glide previews from the solved trims; no per-frame simulation.
function glidePreview(root) {
  const bottom=root.parentElement, note=root.querySelector('strong'), splash=root.querySelector('circle');
  const lines={now:root.querySelector('.glide-now'),base:root.querySelector('.glide-base')};
  return {
    show(current,reference) {
      const {level,text}=glideComparison(current,reference);
      const ends=glideEnds(current,reference);
      for (const [name,path] of Object.entries(lines))
        path.setAttribute('d',ends[name]==null?'':'M9 8L'+ends[name].toFixed(1)+' 31');
      splash.style.display=ends.now==null?'none':'';
      if (ends.now!=null) splash.setAttribute('cx',ends.now.toFixed(1));
      root.dataset.level=level;
      note.textContent=level==='even' && current.ratio===reference.ratio
        ? '1 m降下で約'+Math.round(current.ratio)+' m' : text;
      root.hidden=false;
      bottom.classList.add('forecasting');
    },
    hide() {
      root.hidden=true;
      bottom.classList.remove('forecasting');
    },
  };
}

function difference(id,current,base,unit,digits=1) {
  const item=$(id);
  const delta=Number(current.toFixed(digits))-Number(base.toFixed(digits));
  item.textContent=delta ? (delta>0?'+':'−')+Math.abs(delta).toFixed(digits)+' '+unit : '';
}

export function createDesigner(createView, read, apply, syncPause, plans, trials) {
  const dialog = document.createElement('dialog');
  dialog.id = 'designer';
  dialog.setAttribute('aria-labelledby','design-title');
  dialog.innerHTML = `
    <header>
      <button id="design-close" aria-label="設計を閉じる">${icon('back')}</button>
      <h2 id="design-title">機体設計</h2>
      <button id="design-undo" aria-label="元に戻す" title="元に戻す">${icon('undo')}</button>
      <button id="design-more" aria-haspopup="dialog" title="設計図・設計例・配色・機体データ"><i></i>メニュー</button>
    </header>
    <div class="design-view">
      <div class="design-touch" aria-label="部品をドラッグで調整、余白で回転、ピンチで拡大"></div>
      <svg class="design-lines" aria-hidden="true"></svg>
      <div id="cg-pin" class="mass-pin" hidden></div>
      <div id="np-pin" class="mass-pin" hidden></div>
      <button id="design-overview" hidden>${icon('back')}全体</button>
      <div class="design-metrics">
        <div><span id="design-weight"></span><small id="weight-change"></small></div>
        <div><span id="design-summary"></span><small id="summary-change"></small></div>
      </div>
    </div>
    <section class="design-panel">
      <div class="design-main">
        <div class="design-reading">
          <button id="design-part" aria-haspopup="dialog"><small></small><span></span>${icon('expand')}</button>
          <button id="design-value" title="数値を入力" aria-haspopup="dialog"><output for="design-slider"></output></button>
        </div>
        <div class="design-rule"><input id="design-slider" type="range">
          <div class="design-bounds"><span></span><small id="design-caption"></small><span></span></div>
        </div>
      </div>
      <div class="design-bottom">
        <div id="glide-preview" title="無風・設計速度・尾翼を合わせた予想滑空。点線は変更前" hidden>
          <svg viewBox="0 0 64 36" aria-hidden="true"><path class="glide-water" d="M1 31h62"/><path class="glide-deck" d="M3 8h6M6 8v23"/>
            <path class="glide-base"/><path class="glide-now"/><circle r="2" cy="31"/></svg>
          <strong id="glide-note"></strong>
        </div>
        <div class="design-message">
          <span id="design-brief"></span>
          <button id="design-state" hidden></button>
        </div>
          <button id="glide-guide" hidden>
            <svg viewBox="0 0 84 32" aria-hidden="true"><path/><circle r="3"/></svg>
            <span>無風で最も遠くへ<strong></strong></span>
          </button>
          <div id="trim-status" role="status" hidden>
            <svg viewBox="0 0 64 38" aria-hidden="true">
              <path class="datum" d="M1 21h62"/>
              <g><path d="M5 20 Q12 14 20 17 L54 19 L57 11 L61 11 L60 22 L23 23 Q11 28 5 20Z"/>
                <path d="M14 15h19M20 15v3M52 18h11"/></g>
            </svg>
            <div><strong></strong><small></small></div>
          </div>
        <button id="design-trim" hidden></button>
        <button id="design-fly">飛ばす</button>
      </div>
    </section>
    <dialog id="design-tools" aria-labelledby="tools-title">
      <div class="dialog-top"><h3 id="tools-title"></h3><button data-close aria-label="閉じる">${icon('close')}</button></div>
      <div id="design-parameters"></div>
    </dialog>
    <dialog id="design-details" aria-labelledby="details-title">
      <div class="dialog-top"><h3 id="details-title">設計メニュー</h3><button data-close aria-label="閉じる">${icon('close')}</button></div>
      <div class="design-actions">
        <button id="design-plans" aria-haspopup="dialog">設計図</button>

      </div>
      <div id="design-saving" hidden><span></span><button id="design-discard">変更を破棄</button></div>
      <h3>設計例</h3>
      <div id="design-examples"></div>
      <h3>配色</h3>
      <div id="liveries" role="group" aria-label="カラーセット"></div>
      <details><summary>部品の色</summary><div id="paint"></div></details>
      <details><summary>機体データ</summary>
      <div class="design-stats">
        <span>全備重量<b id="design-mass"></b></span>
        <span>翼端たわみ 1G<b id="design-flex"></b></span>
        <span>機体重量<b id="design-empty"></b></span>
        <span>搭載重量<b id="design-payload"></b></span>
        <span>翼面荷重<b id="design-loading"></b></span>
        <span>搭乗時重心<b id="design-cg"></b></span>
        <span>失速速度目安<b id="design-stall"></b></span>
        <span>中立点<b id="design-np"></b></span>
        <span>静安定余裕<b id="design-margin"></b></span>
        <span>無風での滑空比<b id="design-ratio"></b></span>
      </div>
      <p id="design-hint"></p>
      </details>
      <div class="design-options">
        <label id="design-load"><input type="checkbox">${icon('flex')}たわみを表示</label>
      </div>
    </dialog>
    <dialog id="design-entry" aria-labelledby="entry-title">
      <form>
        <div class="dialog-top"><h3 id="entry-title"></h3><button type="button" data-close aria-label="閉じる">${icon('close')}</button></div>
        <div class="edit-number">
          <button type="button" id="design-less"></button>
          <input type="number" aria-labelledby="entry-title" required><span></span>
          <button type="button" id="design-plus"></button>
        </div>
        <small></small><button type="submit">決定</button>
      </form>
    </dialog>`;
  document.body.append(dialog);
  const viewport=dialog.querySelector('.design-view');
  const slider=$('design-slider'), fly=$('design-fly'), undo=$('design-undo');
  const more=$('design-part'), tools=$('design-tools'), examples=$('design-examples');
  const drafts=designDraft(()=>localStorage);
  const load=$('design-load').querySelector('input');
  const history=[];
  const trimButton=$('design-trim'), trimStatus=$('trim-status');
  const guide=glideGuide($('glide-guide'),slider.parentElement,value=>{remember();update(value);});
  const preview=glidePreview($('glide-preview'));
  let tailSolution, status, lastDraft, target, forecast, baseForecast;
  const stateButton=$('design-state');
  const effect=detail=>document.dispatchEvent(new CustomEvent('design-sound',{detail}));
  stateButton.onclick=()=>{if (status.key) select(status.key,true);};
  trimButton.onclick=()=>{
    const trimTarget=tailSolution.incidence;
    if (trimTarget==null || draft.tailIncidence===trimTarget) return;
    remember();
    update(trimTarget,'tailIncidence');
    effect(status.level==='ready'?'balanced':'select');
  };
  let draft, previous, baseline, key, part, overview, view, weather='day-easy', wind, currentTrial;
  const exampleNames=new WeakMap();
  function loadPlan(values,name) {
    remember();
    draft=trainerDesign(values);
    if (name) exampleNames.set(draft,name);
    select('span',true);
  }
  const library=designLibrary(plans,loadPlan);
  $('design-plans').onclick=()=>{
    details.close();
    library(draft,weather,trials.history(draft,trialClass(weather,wind)),!!currentTrial,wind);
  };
  // Draft objects are immutable. One continuous gesture is one undo step.
  function remember(original=draft,id=key) {
    if (history.at(-1)?.draft===original) return;
    history.push({draft:original,key:id,overview});
    if (history.length>50) history.shift();
    undo.disabled=false;
  }
  undo.onclick=()=>{
    if (!history.length) return;
    const change=history.pop();
    draft=change.draft;
    select(change.key,true,change.overview);
    undo.disabled=!history.length;
  };
  dialog.onkeydown=e=>{
    if (dialog.querySelector('dialog[open]')) return;
    if ((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='z') {
      e.preventDefault();
      undo.click();
    }
  };
  more.onclick=()=>{
    $('tools-title').textContent=partLabels[part]+'の調整';
    const list=$('design-parameters');
    list.replaceChildren();
    const choices={wing:['span','angle'],body:['seat','mount'],tail:['tailIncidence','designSpeed']};
    for (const id of choices[part]) {
      const text=labels[part][id];
      const {step,unit,label}=trainerSettings[id];
      const button=document.createElement('button');
      button.dataset.key=id;
      button.title=label;
      button.setAttribute('aria-pressed',String(id===key));
      button.innerHTML=text+'<small></small>';
      button.querySelector('small').textContent=(isPosition(id)?position(draft[id]):fixed(draft[id],step))+
        (isPosition(id)&&!draft[id]?'':' '+unit);
      button.onclick=()=>{tools.close();select(id,true);};
      list.append(button);
    }
    tools.showModal();
  };
  function showExamples() {
    const standard = {name:'標準に戻す',design:trainerDesign(),description:'体重と配色も初期値に戻します'};
    const choices = [...designExamples(aircraftProfile('custom',draft)), standard];
    examples.replaceChildren(...choices.map(({name,design,description,speed})=>{
      const button=document.createElement('button');
      button.textContent=name;
      button.title=description;
      if (speed) {
        const value=document.createElement('small');
        value.textContent=speed+' m/s';
        button.append(value);
      }
      button.onclick=()=>{details.close();loadPlan(design,speed ? name : undefined);};
      return button;
    }));
  }
  for(const [id,sign] of [['design-less',-1],['design-plus',1]]) {
    $(id).onclick=()=>{
      const {min,max,step}=trainerSettings[key];
      const n=Number.isFinite(number.valueAsNumber)?number.valueAsNumber:draft[key];
      number.value=+Math.max(min,Math.min(max,n+sign*step)).toFixed(2);
      number.oninput();
    };
  }
  const details=$('design-details'), entry=$('design-entry'), number=entry.querySelector('input');
  const saving=$('design-saving');
  let original;
  function trackDraft() {
    const changed=gliderFragment(draft)!==gliderFragment(original);
    if (lastDraft) {
      if (changed) drafts.save(draft);
      else drafts.clear(lastDraft);
    }
    saving.hidden=!changed;
    saving.querySelector('span').textContent=drafts.transient?'このタブのみで保持':'下書きを保存済み';
    if (!currentTrial) $('design-title').textContent=changed?(drafts.transient?'編集中':'下書き ✓'):
      original===previous?'機体設計':'共有された機体';
  }
  $('design-discard').onclick=()=>{details.close();loadPlan(original);};
  number.oninput=()=>{
    $('design-less').disabled=number.valueAsNumber<=Number(number.min);
    $('design-plus').disabled=number.valueAsNumber>=Number(number.max);
  };
  for(const sheet of [details,entry,tools]){
    sheet.querySelector('[data-close]').onclick=()=>sheet.close();
    sheet.onclick=e=>{
      if(e.target!==sheet)return;
      const {left,right,top,bottom}=sheet.getBoundingClientRect();
      if(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom)sheet.close();
    };
  }
  $('design-more').onclick=()=>{
    showExamples();
    details.showModal();
    details.scrollTop=0;
  };
  $('design-value').onclick=()=>{
    const {min,max,step,unit,label}=trainerSettings[key];
    Object.assign(number,{min,max,step,value:draft[key]});
    $('entry-title').textContent=label;
    entry.querySelector('span').textContent=unit;
    entry.querySelector('small').textContent=min+' 〜 '+max+' '+unit+(isPosition(key)?'（前がマイナス）':'');
    const direction=isPosition(key);
    for (const [id,sign] of [['design-less',-1],['design-plus',1]]) {
      const back=sign===-1;
      const label=direction?(back?'← 前':'後 →'):(back?'−':'＋');
      $(id).textContent=label;
      $(id).setAttribute('aria-label',direction?(back?'機首側へ':'尾翼側へ'):(back?'1目盛り減らす':'1目盛り増やす'));
    }
    number.oninput();
    entry.showModal();
    number.focus();number.select();
  };
  entry.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    if(number.valueAsNumber!==draft[key]){remember();update(number.valueAsNumber);}
    entry.close();
  };
  $('design-overview').onclick=()=>select('span',true,true);
  load.onchange=()=>render();
  // Each scheme uses the six editable colours already stored in design links.
  const schemes = [
    ['朱鷺',trainerDesign().colors],
    ['湖風',{wing:'#e6fbff',tip:'#06cbb1',body:'#08547d',boom:'#183951',tail:'#e6fbff',fin:'#008fa1'}],
    ['朝日',{wing:'#ffda59',tip:'#ff6b34',body:'#c33430',boom:'#322d4e',tail:'#fff6d5',fin:'#ff8735'}],
    ['深藍',{wing:'#254987',tip:'#73ebff',body:'#f1faff',boom:'#152841',tail:'#386bc0',fin:'#99f4e4'}],
    ['若葉',{wing:'#eff9d9',tip:'#82c717',body:'#008665',boom:'#253635',tail:'#d9f598',fin:'#008665'}],
  ];
  for (const [name,colors] of schemes) {
    const button=document.createElement('button');
    button.type='button';
    button.textContent=name;
    button.style.setProperty('--base',colors.wing);
    button.style.setProperty('--stripe',colors.tip);
    button.style.setProperty('--trim',colors.body);
    button.onclick=()=>{
      if (button.getAttribute('aria-pressed')==='false') {
        remember();
        draft=trainerDesign({...draft,colors});
        render();
      }
      details.close();
    };
    $('liveries').append(button);
  }
  const paints={};
  for(const [id,text] of Object.entries({wing:'主翼',tip:'翼端',body:'胴体',boom:'ブーム',tail:'水平',fin:'垂直'})) {
    const label=document.createElement('label');
    const input=document.createElement('input');
    input.type='color';
    input.setAttribute('aria-label',text+'の色');
    let painting=false;
    input.onclick=()=>{painting=false;};
    input.oninput=()=>{
      if (!painting) remember();
      painting=true;
      draft=trainerDesign({...draft,colors:{...draft.colors,[id]:input.value}});
      render();
    };
    paints[id]=input;
    label.append(input,text);
    $('paint').append(label);
  }

  function select(id, reset=false, showAll=false) {
    if(reset) delete viewport.dataset.orbit;
    key=id;
    tailSolution=undefined;
    guide.reset();
    const {part:next,min,max,step,label}=trainerSettings[id];
    part=next;
    overview=showAll;
    dialog.classList.toggle('overview',overview);
    dialog.querySelector('.design-main').hidden=overview;
    more.querySelector('small').textContent=partLabels[part];
    more.querySelector('span').textContent=labels[part][id];
    $('design-overview').hidden=overview && !viewport.hasAttribute('data-orbit');
    Object.assign(slider,{min,max,step});
    slider.setAttribute('aria-label',label);
    const [left,right]=dialog.querySelectorAll('.design-bounds span');
    const trimming=key==='tailIncidence';
    left.textContent=trimming?'機首上げ':isPosition(key)?'機首側':min;
    right.textContent=trimming?'機首下げ':isPosition(key)?'尾翼側':max;
    dialog.classList.toggle('trimming',trimming);
    render(reset);
  }
  function showTrim(profile,rule,trim) {
    const trimming=key==='tailIncidence';
    const tuningSpeed=key==='designSpeed';
    trimButton.hidden=!isTrim(key);
    rule.classList.remove('has-trim');
    trimStatus.hidden=!trimming;
    $('design-brief').hidden=isTrim(key);
    if(!isTrim(key)) {
      $('design-caption').classList.remove('unstable');
      return;
    }
    // The target is independent of the current angle, but not of speed.
    if (tuningSpeed) tailSolution=guide.show(profile);
    tailSolution ??= trainerTailTrim(profile);
    const {incidence:trimTarget,reason,glideRatio,stable}=tailSolution;
    const warning=stable===false;
    $('design-caption').classList.toggle('unstable',warning);
    const ready=trimTarget===draft.tailIncidence;
    trimStatus.classList.toggle('unstable',warning && ready);
    const problem={lift:'浮く力が不足',range:'尾翼の調整範囲外',stability:'姿勢が不安定'}[reason];
    trimButton.hidden=ready && !warning;
    trimButton.disabled=ready || !!problem;
    trimButton.textContent=problem || (ready?'調整済み':'尾翼を合わせる');
    const caption=rule.querySelector('small');
    if (tuningSpeed) {
      caption.textContent=problem ? (reason==='lift'?'速度を上げる':'速度を変更') :
        warning?'揺れが収まりません':(ready?'':'調整後 ')+glideDistance(glideRatio);
      return;
    }
    const direction=trim ? Math.sign(trim.bodyShift) : 0;
    const state=ready?(warning?'揺れが増幅':'釣り合い'):reason==='stability'?'不安定':!trim?'揚力不足':direction>0?'機首下げ':'機首上げ';
    trimStatus.querySelector('strong').textContent=state;
    trimStatus.querySelector('small').textContent=draft.designSpeed.toFixed(1)+' m/s';
    trimStatus.style.setProperty('--pitch',ready||!trim?'0deg':-direction*14+'deg');
    trimStatus.classList.toggle('balanced',ready && !warning);
    if(trimTarget!=null) {
      const {min,max}=trainerSettings.tailIncidence;
      rule.style.setProperty('--target',(trimTarget-min)/(max-min));
      rule.classList.add('has-trim');
    }
    caption.textContent=problem || warning?'設計速度を変更':'目標 '+degrees(trimTarget);
  }
  function render(reset=false) {
    const profile=aircraftProfile('custom',draft);
    const loads=designLoads(profile);
    const {min,max,unit,step}=trainerSettings[key];
    slider.value=draft[key];
    dialog.dataset.part=part;
    const format=n=>isPosition(key)?position(n):fixed(n,step);
    const reading=key==='tailIncidence'?degrees(draft[key]).slice(0,-1):format(draft[key]);
    const suffix=isPosition(key)&&draft[key]===0?'':unit;
    slider.setAttribute('aria-valuetext',(key==='tailIncidence'?'標準比 ':'')+reading+' '+suffix);
    const rule=slider.parentElement;
    rule.style.setProperty('--progress',100*(draft[key]-min)/(max-min)+'%');
    rule.style.setProperty('--old',(previous[key]-min)/(max-min));
    rule.classList.toggle('changed',!isTrim(key) && draft[key]!==previous[key]);
    dialog.querySelector('output').innerHTML=reading+' <small>'+suffix+'</small>';
    $('design-value').setAttribute('aria-label',trainerSettings[key].label+' '+reading+suffix+' を入力');
    $('design-mass').textContent=profile.mass.toFixed(1)+' kg';
    $('design-empty').textContent=profile.emptyMass.toFixed(1)+' kg';
    $('design-payload').textContent=(profile.mass-profile.emptyMass).toFixed(1)+' kg';
    $('design-flex').textContent=(loads.wing.leftTip*100).toFixed(0)+' cm';
    $('design-loading').textContent=loads.wingLoading.toFixed(2)+' kg/m²';
    $('design-cg').textContent=loads.cgPercent.toFixed(1)+'%';
    $('design-np').textContent=loads.npPercent.toFixed(1)+'%';
    $('design-margin').textContent=loads.margin.toFixed(1)+'%';
    $('design-margin').classList.toggle('unstable',loads.aftCgPercent>=loads.npPercent);
    $('design-stall').textContent=loads.stallSpeed.toFixed(1)+' m/s';
    const hint=designHint(key,profile,loads,previous,{showHeight:false});
    const trim=trainerTrim(profile);
    $('design-ratio').textContent=trim?.reachable ? glideDistance(trim.glideRatio) : '釣り合いの調整が必要';
    $('design-hint').textContent=hint;
    $('design-weight').textContent='総重量 '+$('design-mass').textContent;
    const summary=$('design-summary');
    difference('weight-change',profile.mass,baseline.mass,'kg');
    function metric(name,current,base,unit,digits=1,deltaUnit=unit) {
      summary.textContent=name+' '+current.toFixed(digits)+(unit==='%'?'':' ')+unit;
      difference('summary-change',current,base,deltaUnit,digits);
    }
    if(part==='body') metric('重心',loads.cgPercent,baseline.cgPercent,'%',1,'pt');
    else if(isTrim(key)) metric('失速の目安',loads.stallSpeed,baseline.stallSpeed,'m/s');
    else if(key==='angle'||key==='joint')
      metric('翼端の高さ',100*wingRise(draft,draft.span/2),100*wingRise(previous,previous.span/2),'cm',0);
    else if(part==='tail'||key==='incidence') metric('安定余裕',loads.margin,baseline.margin,'%',1,'pt');
    else metric('翼のしなり',100*loads.wing.leftTip,100*baseline.wing.leftTip,'cm',0);
    summary.classList.toggle('unstable',part==='body' && loads.aftCgPercent>=loads.npPercent);
    const brief=$('design-brief');
    brief.textContent=key==='span' && draft.span!==previous.span
      ? (draft.span>previous.span ? '低速で浮きやすくなる' : '低速で失速しやすくなる') : hint;
    const caption=$('design-caption');
    caption.textContent=draft[key]===previous[key]?'':'変更前 '+format(previous[key])+' '+unit;
    if (key==='wall') caption.textContent='点線は荷重をかける前の翼';
    if (key==='joint') caption.textContent='中心から翼端までの割合';
    if (key==='angle') caption.textContent='左右の翼が同時に動きます';
    if (key==='wall' && draft.wall===previous.wall) brief.textContent='翼端を下げると桁が厚くなり、たわみが減ります';
    if(key==='span' && draft.span===previous.span) {
      brief.textContent='翼端をドラッグ';
    }
    if(key==='span' && exampleNames.has(draft)) {
      caption.textContent=exampleNames.get(draft)+'　'+draft.designSpeed.toFixed(1)+' m/s';
      brief.textContent='尾翼 '+degrees(draft.tailIncidence)+' で釣り合い調整済み';
    }
    if(part==='body') caption.textContent=hint;
    $('design-more').style.setProperty('--paint',draft.colors[part]);
    $('design-more').style.setProperty('--accent',draft.colors.tip);
    schemes.forEach(([,colors],i)=>{
      const chosen=Object.keys(colors).every(k=>draft.colors[k]===colors[k]);
      $('liveries').children[i].setAttribute('aria-pressed',String(chosen));
    });
    for(const [id,input] of Object.entries(paints)) {
      if(input.value!==draft.colors[id]) input.value=draft.colors[id];
    }
    showTrim(profile,rule,trim);
    if (lastDraft!==draft) {
      trackDraft();
      target=isTrim(key)?tailSolution:trainerTailTrim(profile);
      status=readiness(profile,loads,trim,target);
      forecast=glideForecast(target,loads);
      lastDraft=draft;
    }
    stateButton.dataset.level=status.level;
    stateButton.textContent=status.text;
    // Only suggest another part when there is no local correction.
    stateButton.hidden=!status.key || status.key===key || (isTrim(key) && status.key==='tailIncidence');
    if (isTrim(key) && !stateButton.hidden) {
      trimButton.hidden=true;
      trimStatus.hidden=true;
    }
    if (part==='body') {
      brief.textContent=balanceHint(profile,loads,trim,target);
      $('design-hint').textContent=brief.textContent;
    }

    const intro=overview && draft.span===previous.span && stateButton.hidden;
    if (intro) brief.textContent='機体をタップして調整';
    brief.hidden ||= !stateButton.hidden && part!=='body';
    const forecasting=!intro && !isTrim(key) && part!=='body';

    if (forecasting) preview.show(forecast,baseForecast);
    else preview.hide();
    slider.setAttribute('aria-describedby',trimStatus.hidden
      ? (forecasting?'design-caption glide-note':'design-caption')+(brief.hidden?'':' design-brief')
      : 'trim-status design-caption');
    if (isTrim(key)) $('design-hint').textContent=balanceHint(profile,loads,trim,tailSolution);
    const flex=key==='wall';
    load.disabled=flex;
    load.parentElement.hidden=flex;
    view(profile,loads,focusFor(key),reset,load.checked || flex,{previous,balanced:status.level==='ready'});
  }
  function update(value, setting=key) {
    const next=trainerDesign({...draft,[setting]:value});
    if(draft[setting]===next[setting]) return;
    draft=next;
    render();
  }
  // Coarse finger movements can cross several hundredths of a degree.
  // Leave numeric entry and keyboard unsnapped for fine adjustments.
  function dragValue(value) {
    const trimTarget=tailSolution?.incidence;
    if (key==='tailIncidence' && trimTarget!=null && Math.abs(value-trimTarget)<=.08) return trimTarget;
    return value;
  }
  let sliding=false, touching=false;
  slider.onpointerdown=()=>{touching=true;};
  function adjustment(id, before) {
    if (before==null || draft[id]===before) return;
    effect(status.level==='ready' && id==='tailIncidence' ? 'balanced' : draft[id]>before?'increase':'decrease');
  }
  let startValue;
  slider.oninput=()=>{
    if(!sliding) {remember(); startValue=draft[key];}
    sliding=true;
    if (touching) slider.valueAsNumber=dragValue(slider.valueAsNumber);
    update(slider.valueAsNumber);
  };
  slider.onchange=()=>{
    adjustment(key,startValue);
    startValue=undefined;
    sliding=false;
  };
  slider.onpointerup=slider.onpointercancel=()=>{sliding=touching=false;};
  const drawHandles=designHandles(viewport,{
    select, tap:(id,reset)=>{select(id,reset);effect('view');},
    state:()=>({key,part,draft}),
    update:value=>update(dragValue(value)),

    restore:(original,id)=>{draft=original;select(id,false,overview);},
    commit:(original,id)=>{
      if(draft[id]!==original[id]) {
        remember(original,id);
        adjustment(id,original[id]);
      }
    },
  });
  const launch = $('launch');
  let applying = false;
  function launchState() {
    fly.disabled = applying || launch.disabled;
    fly.textContent = applying ? '準備中…' : launch.dataset.ready === 'true' ? '飛ばす' : launch.textContent;
  }
  new MutationObserver(launchState).observe(launch,{attributes:true,childList:true});
  function open(shared, trial) {
    currentTrial=trial;
    previous = trainerDesign(read());
    original = shared ? trainerDesign(shared) : previous;
    const resumed=drafts.open(shared);
    const keepUndo=resumed && draft && gliderFragment(resumed)===gliderFragment(draft);
    draft = keepUndo ? draft : resumed ?? original;
    lastDraft = undefined;
    const base = aircraftProfile('custom',previous);
    baseline = {...designLoads(base),mass:base.mass};
    baseForecast = glideForecast(trainerTailTrim(base),baseline);
    $('design-plans').title=trial?'前回 '+trialMark(trial)+' の機体と比較':'設計図を保存・比較・共有';
    $('design-plans').textContent='設計図を保存・比較';
    if(trial)dialog.removeAttribute('aria-labelledby');
    else dialog.setAttribute('aria-labelledby','design-title');
    dialog.setAttribute('aria-label',trial?'再設計':'機体設計');
    dialog.querySelector('h2').classList.toggle('shared',!!shared || !!trial);
    if(!keepUndo) {
      history.length=0;
      if(resumed && gliderFragment(resumed)!==gliderFragment(original)) remember(original,'span');
    }
    undo.disabled=!history.length;
    load.checked=false;
    dialog.showModal();
    dialog.focus({preventScroll:true});
    syncPause();
    launchState();
    view ??= createView(drawHandles);
    let focus='span';
    if (trial) {
      const profile=aircraftProfile('custom',draft);
      focus=readiness(profile,designLoads(profile),trainerTrim(profile),trainerTailTrim(profile)).key ?? trial.delta?.key ?? 'span';
      $('design-title').textContent='前回 '+trialMark(trial);
    }
    select(focus,true,!trial);
  }
  $('design-close').onclick = $('design-title').onclick = () => dialog.close();
  dialog.onclose = () => { drawHandles.clear(); guide.reset(); sliding=touching=false; syncPause(); };
  async function launchDesign() {
    if (applying) return;
    applying = true;
    launchState();
    try {
      const launched=draft;
      await apply(launched);
      document.dispatchEvent(new Event('design-launch'));
      drafts.clear(launched);
      dialog.close();
      $('viewer').focus({ preventScroll:true });
    } catch (error) {
      console.error(error);
      trimStatus.hidden=true;
      guide.reset();
      trimButton.hidden=true;
      preview.hide();
      stateButton.hidden=true;
      $('design-brief').hidden=false;
      $('design-brief').textContent = '機体を準備できませんでした';
    } finally { applying = false; launchState(); }
  }
  const warn=preflightSheet(select,launchDesign);
  fly.onclick=()=>{
    if (applying || launch.disabled) return;
    if (launch.dataset.ready !== 'true') return launch.click();
    const advice=preflightAdvice(aircraftProfile('custom',draft));
    if (advice) {effect('open');warn(advice);}
    else launchDesign();
  };
  let resultTrial;
  $('create-glider').onclick=()=>open();
  const redesign=document.createElement('button');
  redesign.id='redesign';
  redesign.textContent='再設計';
  redesign.setAttribute('aria-haspopup','dialog');
  redesign.onclick=()=>open(undefined,resultTrial);
  $('result-ranking').after(redesign);
  return {
    input:viewport.querySelector('.design-touch'),panel:dialog.querySelector('.design-panel'),
    get open() { return dialog.open; },
    openDraft:open,
    result(trial){ resultTrial=trial; },
    show(custom,conditions='day-easy',windNumber) {
      wind=windNumber;
      weather=conditions;
      redesign.hidden = !custom;
    },
  };
}
