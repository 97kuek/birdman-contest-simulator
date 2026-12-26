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
const partLabels={wing:'主翼',body:'胴体',tail:'尾翼'};
const primary={span:'翼の長さ',seat:'搭乗位置',tailIncidence:'釣り合い'};
const primaryLabels={span:'主翼の長さ',seat:'胴体の搭乗位置',tailIncidence:'尾翼の釣り合い'};
const groups={
  wing:{angle:'上反角',joint:'折れ点',incidence:'主翼角',wall:'桁厚'},
  body:{mount:'主翼位置',pilot:'体重'},
  tail:{designSpeed:'設計速度',tail:'尾翼幅',boom:'ブーム長'},
};
const icons = {
  back:'M15 5l-7 7 7 7', undo:'M8 4 3 9l5 5M4 9h10a6 6 0 0 1 0 12h-3',
  plus:'M4 12h16M12 4v16', minus:'M4 12h16', reset:'M4 10a8 8 0 1 1 2 8M4 4v6h6', expand:'m6 9 6 6 6-6',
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
      <button id="design-plans" aria-haspopup="dialog" title="設計図を保存・比較・共有">設計図${icon('expand')}</button>
      <button id="design-more" aria-haspopup="dialog" aria-label="詳細・配色・機体データ" title="詳細・配色・機体データ"><i></i>詳細</button>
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
      <div class="design-rail">
        <button id="design-policy" aria-label="設計方針を試す" aria-haspopup="dialog">方針${icon('expand')}</button>
        <div id="design-parameters" role="group" aria-label="調整項目">
          ${Object.entries(primary).map(([key,text])=>`<button data-key="${key}" aria-label="${primaryLabels[key]}">${text}</button>`).join('')}
          <button id="design-part" aria-haspopup="dialog"><span></span>${icon('expand')}</button>
        </div>
      </div>
      <div class="design-main">
        <div class="design-reading">
          <button id="design-state"></button>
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
        <span id="design-brief"></span>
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
    <dialog id="design-examples" aria-labelledby="examples-title">
      <div class="dialog-top"><h3 id="examples-title">設計方針を試す</h3><button data-close aria-label="閉じる">${icon('close')}</button></div>
      <p>体重と配色を引き継ぎ、標準機から調整します。選ぶとすぐに反映され、↶ で元に戻せます。</p>
      <div></div>
    </dialog>
    <dialog id="design-tools" aria-labelledby="tools-title">
      <div class="dialog-top"><h3 id="tools-title">その他の調整</h3><button data-close aria-label="閉じる">${icon('close')}</button></div>
      ${Object.entries(groups).map(([part,items])=>`
        <h4>${partLabels[part]}</h4>
        <div>${Object.entries(items).map(([key,text])=>`<button data-key="${key}">${text}<small></small></button>`).join('')}</div>
      `).join('')}
    </dialog>
    <dialog id="design-details" aria-labelledby="details-title">
      <div class="dialog-top"><h3 id="details-title">機体データ</h3><button data-close aria-label="閉じる">${icon('close')}</button></div>
      <div id="design-saving" hidden><span></span><button id="design-discard">変更を破棄</button></div>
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
      <h3>配色</h3><div id="paint"></div>
      <div class="design-options">
        <label id="design-load"><input type="checkbox">${icon('flex')}たわみを表示</label>
        <button id="design-reset">${icon('reset')}標準に戻す</button>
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
    if (!isTrim(key)) return select('tailIncidence',true);
    const trimTarget=tailSolution.incidence;
    if (trimTarget==null || draft.tailIncidence===trimTarget) return;
    remember();
    update(trimTarget,true,'tailIncidence');
  };
  let draft, previous, baseline, key, part, view, weather='day-easy', currentTrial;
  const exampleNames=new WeakMap();
  function loadPlan(values,name) {
    remember();
    draft=trainerDesign(values);
    if (name) exampleNames.set(draft,name);
    select('span',true);
  }
  const library=designLibrary(plans,loadPlan);
  $('design-plans').onclick=()=>library(draft,weather,trials.history(draft,weather),!!currentTrial);
  // Draft objects are immutable. One continuous gesture is one undo step.
  function remember(original=draft,id=key) {
    if (history.at(-1)?.draft===original) return;
    history.push({draft:original,key:id});
    if (history.length>50) history.shift();
    undo.disabled=false;
  }
  undo.onclick=()=>{
    if (!history.length) return;
    const change=history.pop();
    draft=change.draft;
    select(change.key);
    undo.disabled=!history.length;
  };
  dialog.onkeydown=e=>{
    if (dialog.querySelector('dialog[open]')) return;
    if ((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='z') {
      e.preventDefault();
      undo.click();
    }
  };
  const settings=dialog.querySelectorAll('#design-parameters [data-key],#design-tools [data-key]');
  for (const button of settings) {
    button.title=trainerSettings[button.dataset.key].label;
    button.onclick=()=>{tools.close();select(button.dataset.key,true);};
  }
  more.onclick=()=>{
    for(const button of tools.querySelectorAll('[data-key]')) {
      const id=button.dataset.key, {step,unit}=trainerSettings[id];
      button.querySelector('small').textContent=(isPosition(id)?position(draft[id]):fixed(draft[id],step))+
        (isPosition(id)&&!draft[id]?'':' '+unit);
    }
    tools.showModal();
  };
  $('design-policy').onclick=()=>{
    const list=examples.lastElementChild;
    list.replaceChildren();
    for (const {name,design,description,speed} of designExamples(aircraftProfile('custom',draft))) {
      const button=document.createElement('button');
      button.innerHTML=`<b>${name}</b><span>${speed} m/s</span><small>${description}</small>${icon('back')}`;
      button.onclick=()=>{examples.close();loadPlan(design,name);};
      list.append(button);
    }
    examples.showModal();
  };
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
  for(const sheet of [details,entry,tools,examples]){
    sheet.querySelector('[data-close]').onclick=()=>sheet.close();
    sheet.onclick=e=>{
      if(e.target!==sheet)return;
      const {left,right,top,bottom}=sheet.getBoundingClientRect();
      if(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom)sheet.close();
    };
  }
  $('design-more').onclick=()=>details.showModal();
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
  $('design-overview').onclick=()=>select('span',true);
  load.onchange=()=>render();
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

  function select(id, reset=false) {
    if(reset) delete viewport.dataset.orbit;
    key=id;
    tailSolution=undefined;
    guide.reset();
    const {part:next,min,max,step,label}=trainerSettings[id];
    part=next;
    more.querySelector('span').textContent=groups[part][id] ?? 'その他';
    more.setAttribute('aria-pressed',String(!primary[id]));
    for(const button of settings) {
      button.setAttribute('aria-pressed',String(button.dataset.key===key));
    }
    $('design-overview').hidden=id==='span' && (reset || !viewport.hasAttribute('data-orbit'));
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
    trimButton.hidden=!isTrim(key) && part!=='body';
    rule.classList.remove('has-trim');
    trimStatus.hidden=!trimming;
    $('design-brief').hidden=isTrim(key);
    if(!isTrim(key)) {
      $('design-caption').classList.remove('unstable');
      trimButton.classList.remove('balanced');
      trimButton.textContent='尾翼で調整';
      trimButton.disabled=false;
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
    trimButton.hidden=ready && trimming && !warning;
    trimButton.disabled=ready || !!problem;
    trimButton.classList.toggle('balanced',ready && !warning);
    if (problem) trimButton.textContent=problem;
    else if (ready) trimButton.textContent=warning?'調整済み':'✓ 調整済み';
    else trimButton.textContent='尾翼を合わせる';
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
    stateButton.textContent=status.key===key && status.level==='adjust'?'釣り合いまで '+Math.abs(target.incidence-draft.tailIncidence).toFixed(2)+'°':status.text;
    stateButton.disabled=!status.key || status.key===key;
    stateButton.setAttribute('aria-label',stateButton.textContent);
    if (part==='body') {
      trimButton.hidden=true;
      brief.textContent=balanceHint(profile,loads,trim,target);
      $('design-hint').textContent=brief.textContent;
    }

    brief.hidden ||= !trimButton.hidden;
    const forecasting=!isTrim(key) && part!=='body';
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
  function update(value, audibly=true, setting=key) {
    const next=trainerDesign({...draft,[setting]:value});
    if(draft[setting]===next[setting]) return;
    const prior=status;
    draft=next;
    render();
    if (audibly && prior.level!=='ready' && status.level==='ready') effect('balanced');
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
  slider.oninput=()=>{
    if(!sliding) remember();
    sliding=true;
    if (touching) slider.valueAsNumber=dragValue(slider.valueAsNumber);
    update(slider.valueAsNumber);
  };
  slider.onchange=()=>{sliding=false;};
  slider.onpointerup=slider.onpointercancel=()=>{sliding=touching=false;};
  $('design-reset').onclick=()=>{remember();draft=trainerDesign();select('span',true);details.close();};
  const drawHandles=designHandles(viewport,{
    select, state:()=>({key,part,draft}),
    update:value=>update(dragValue(value),false),

    restore:(original,id)=>{draft=original;select(id);},
    commit:(original,id)=>{
      if(draft[id]!==original[id]) {
        remember(original,id);
        effect(status.level==='ready' && id==='tailIncidence' ? 'balanced' : draft[id]>original[id]?'extend':'shorten');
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
    $('design-plans').title=trial?'前回 '+(trial.cm/100).toFixed(2)+' m の機体と比較':'設計図を保存・比較・共有';
    $('design-plans').firstChild.textContent=trial?'比較':'設計図';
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
      $('design-title').textContent='前回 '+(trial.cm/100).toFixed(2)+' m';
    }
    select(focus,true);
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
      drafts.clear(launched);
      dialog.close();
      $('viewer').focus({ preventScroll:true });
    } catch (error) {
      console.error(error);
      trimStatus.hidden=true;
      guide.reset();
      trimButton.hidden=true;
      preview.hide();
      $('design-brief').hidden=false;
      $('design-brief').textContent = '機体を準備できませんでした';
    } finally { applying = false; launchState(); }
  }
  const warn=preflightSheet(select,launchDesign);
  fly.onclick=()=>{
    if (applying || launch.disabled) return;
    if (launch.dataset.ready !== 'true') return launch.click();
    const advice=preflightAdvice(aircraftProfile('custom',draft));
    if (advice) warn(advice);
    else launchDesign();
  };
  let resultTrial;
  const actions = ['create-glider','result-ranking'].map((id,index) => {
    const button = document.createElement('button');
    button.id = index ? 'redesign' : 'edit-design';
    button.textContent = index ? '再設計' : '機体設計';
    button.setAttribute('aria-haspopup','dialog');
    button.onclick = () => open(undefined,index ? resultTrial : null);
    $(id).after(button);
    return button;
  });
  return {
    input:viewport.querySelector('.design-touch'),panel:dialog.querySelector('.design-panel'),
    get open() { return dialog.open; },
    openDraft:open,
    result(trial){ resultTrial=trial; },
    show(custom,conditions='day-easy') {
      weather=conditions;
      $('show-ranking').hidden = custom;
      for (const button of actions) button.hidden = !custom;
    },
  };
}
