import { trainerDesign, trainerSettings } from '../domain/trainer.js';
import { aircraftProfile } from '../domain/aircraft-profiles.js';
import { designLoads } from '../domain/aircraft-dynamics.js';
import { trainerTrim, trainerTailTrim } from '../domain/trainer-trim.js';
import { byId as $ } from './dom.js';
import { designHandles } from './design-handles.js';
import { glideGuide } from './glide-guide.js';
import { designLibrary, preflightSheet } from './design-library.js';
import { preflightAdvice, designHint } from './design-advice.js';
import './designer.css';

const isTrim = key => key==='tailIncidence'||key==='designSpeed';
const isPosition = id => id==='seat' || id==='mount';
const panels = {
  wing:['span','incidence','joint','angle','mount','wall'],
  body:['pilot','seat','mount'],
  tail:['tailIncidence','designSpeed','tail','boom'],
};
const paintParts = {wing:['wing','tip'],body:['body'],tail:['tail','fin','boom']};
const labels = {span:'翼幅',joint:'上反位置',mount:'主翼位置',pilot:'体重',wall:'桁厚',tail:'尾翼幅',tailIncidence:'取付角'};
const icons = {
  back:'M15 5l-7 7 7 7', undo:'M8 4 3 9l5 5M4 9h10a6 6 0 0 1 0 12h-3',
  reset:'M4 10a8 8 0 1 1 2 8M4 4v6h6', expand:'m6 9 6 6 6-6',
  flex:'M2 8q10 7 20 0M2 15h20',
  less:'M5 12h14', more:'M5 12h14M12 5v14',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
const fixed = (n,step) => n.toFixed(step===1?0:step>=.1?1:2);
const degrees = n => (n>0?'+':'')+n.toFixed(2)+'°';
const position = n => n===0?'標準':(n>0?'後ろ ':'前 ')+Math.abs(n);

function balanceHint(profile,loads) {
  if (loads.margin<=0) return '重心が中立点より後ろです';
  if (loads.aftCgPercent>=loads.npPercent) return '体を最後まで引くと静安定を失います';
  const trim=trainerTrim(profile);
  const at=profile.trainer.designSpeed.toFixed(1)+' m/s';
  if (!trim) return at+' での滑空が難しい設計です';
  const mm=trim.bodyShift*1000;
  const target=trainerTailTrim(profile);
  if (target.incidence===profile.trainer.tailIncidence) return target.stable
    ? at+' で体を中央に置くと釣り合います' : at+' では揺れが収まりません';
  const pitch=mm>0?'機首下げ':'機首上げ';
  if (!trim.reachable) return pitch+'が強く、'+at+' では体重移動の範囲外';
  return pitch+'傾向　'+at+' で腰を'+(mm>0?'後ろ':'前')+'へ約'+Math.max(1,Math.round(Math.abs(mm)))+' mm';
}

export function createDesigner(createView, read, apply, syncPause, plans) {
  const dialog = document.createElement('dialog');
  dialog.id = 'designer';
  dialog.setAttribute('aria-labelledby','design-title');
  dialog.innerHTML = `
    <header>
      <button id="design-close" aria-label="設計を閉じる">${icon('back')}</button>
      <h2 id="design-title">機体設計</h2>
      <button id="design-plans" aria-haspopup="dialog" title="設計図を保存・比較・共有">設計図${icon('expand')}</button>
      <button id="design-undo" aria-label="元に戻す" title="元に戻す">${icon('undo')}</button>
      <button id="design-reset" title="標準に戻す">${icon('reset')}標準に戻す</button>
    </header>
    <div class="design-view">
      <div class="design-touch" aria-label="機体をドラッグで回転、ピンチで拡大"></div>
      <svg class="design-lines" aria-hidden="true"></svg>
      <div id="cg-pin" class="mass-pin" hidden></div>
      <div id="np-pin" class="mass-pin" hidden></div>
      <button id="design-overview" hidden>${icon('back')}全体</button>
      <div class="design-metrics">
        <span>全備重量<b id="design-mass"></b></span>
        <span>翼端たわみ 1G<b id="design-flex"></b></span>
        <span hidden>翼面荷重<b id="design-loading"></b></span>
        <span>搭乗時重心<b id="design-cg"></b></span>
        <span>失速速度目安<b id="design-stall"></b></span>
        <span hidden>中立点<b id="design-np"></b></span>
        <span hidden>静安定余裕<b id="design-margin"></b></span>
      </div>
    </div>
    <section class="design-panel">
      <div class="design-nav">
        <label class="design-part"><select id="design-part" aria-label="部位を選択">
          <option value="wing">主翼</option><option value="body">胴体</option><option value="tail">尾翼</option>
        </select>${icon('expand')}</label>
        <div id="design-fields" role="group" aria-label="調整項目"></div>
      </div>
      <div class="design-tune">
        <div class="design-reading"><output for="design-slider"></output><span class="trim-reference">標準比</span><span id="design-hint"></span>
          <button id="glide-guide" hidden>
            <svg viewBox="0 0 84 32" aria-hidden="true"><path/><circle r="3"/></svg>
            <span>無風で滑空比最大<strong></strong></span>
          </button>
          <div id="trim-status" role="status" hidden>
            <svg viewBox="0 0 64 38" aria-hidden="true">
              <path class="datum" d="M1 21h62"/>
              <g><path d="M5 20 Q12 14 20 17 L54 19 L57 11 L61 11 L60 22 L23 23 Q11 28 5 20Z"/>
                <path d="M14 15h19M20 15v3M52 18h11"/></g>
            </svg>
            <div><strong></strong><small></small></div>
          </div>
        </div>
        <div class="design-scale">
          <button id="design-minus" aria-label="1段階減らす">${icon('less')}</button>
          <div class="design-rule"><input id="design-slider" type="range" aria-describedby="design-hint">
            <div class="design-bounds"><span></span><small id="design-caption"></small><span></span></div>
          </div>
          <button id="design-plus" aria-label="1段階増やす">${icon('more')}</button>
        </div>
      </div>
      <div class="design-bottom"><div id="paint"></div>
        <button id="design-trim" hidden></button>
        <label id="design-load"><input type="checkbox">${icon('flex')}たわみ</label>
        <button id="design-fly">この機体で行く</button>
      </div>
    </section>`;
  document.body.append(dialog);
  const viewport=dialog.querySelector('.design-view');
  const slider=$('design-slider'), fly=$('design-fly'), undo=$('design-undo');
  const fields=$('design-fields'), partSelect=$('design-part');
  const load=$('design-load').querySelector('input');
  const history=[];
  const trimButton=$('design-trim'), trimStatus=$('trim-status');
  const guide=glideGuide($('glide-guide'),slider.parentElement,value=>{remember();update(value);});
  let tailSolution;
  trimButton.onclick=()=>{
    if (!isTrim(key)) return select('tailIncidence',true);
    const trimTarget=tailSolution.incidence;
    if (trimTarget==null || draft.tailIncidence===trimTarget) return;
    remember();
    draft=trainerDesign({...draft,tailIncidence:trimTarget});
    render();
  };
  let draft, previous, key, part, view, weather='day-easy';
  function loadPlan(values) {
    remember();
    draft=trainerDesign(values);
    select('span',true);
  }
  const library=designLibrary(plans,loadPlan);
  $('design-plans').onclick=()=>library(draft,weather);
  // Draft objects are immutable. One continuous gesture is one undo step.
  function remember() {
    if (history.at(-1)?.draft===draft) return;
    history.push({draft,key});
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
    if ((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='z') {
      e.preventDefault();
      undo.click();
    }
  };
  const choices=new Map();
  for(const [id,setting] of Object.entries(trainerSettings)) {
    const button=document.createElement('button');
    button.title=setting.label;
    button.onclick=()=>select(id);
    choices.set(id,button);
  }
  partSelect.onchange=()=>select(panels[partSelect.value][0],true);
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
    key=id;
    tailSolution=undefined;
    guide.reset();
    const {part:next,min,max,step,label}=trainerSettings[id];
    if (next!==part) {
      part=next;
      partSelect.value=part;
      fields.replaceChildren(...panels[part].map(name=>choices.get(name)));
    }
    for(const [name,button] of choices) {
      button.textContent=name==='mount' && part==='wing'?'前後':labels[name]??trainerSettings[name].label;
      button.setAttribute('aria-pressed',name===key);
    }
    $('design-overview').hidden=part==='wing';
    $('design-load').hidden=part!=='wing';
    for(const field of ['flex','stall','np','margin']) {
      $('design-'+field).parentElement.hidden=(field==='np'||field==='margin')!==(part==='body');
    }
    $('design-loading').parentElement.hidden=!isTrim(key);
    if (isTrim(key)) $('design-flex').parentElement.hidden=true;
    Object.assign(slider,{min,max,step});
    slider.setAttribute('aria-label',label);
    const [left,right]=dialog.querySelectorAll('.design-bounds span');
    const trimming=key==='tailIncidence';
    left.textContent=trimming?'機首上げ':isPosition(key)?'機首側':min;
    right.textContent=trimming?'機首下げ':isPosition(key)?'尾翼側':max;
    $('paint').hidden=isTrim(key);
    slider.setAttribute('aria-describedby',trimming?'trim-status':key==='designSpeed'?'design-caption':
      part==='body'?'design-hint design-caption':'design-hint');
    dialog.classList.toggle('trimming',trimming);
    render(reset);
  }
  function showTrim(profile,rule) {
    const trimming=key==='tailIncidence';
    const tuningSpeed=key==='designSpeed';
    trimButton.hidden=!isTrim(key) && part!=='body';
    rule.classList.remove('has-trim');
    trimStatus.hidden=!trimming;
    $('design-hint').hidden=isTrim(key);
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
    const problem={lift:'揚力不足',range:'尾翼の調整範囲外',stability:'縦の安定性不足'}[reason];
    trimButton.disabled=ready || !!problem;
    trimButton.classList.toggle('balanced',ready && !warning);
    if (problem) trimButton.textContent=problem;
    else if (ready) trimButton.textContent=warning?'トリム済み':'✓ トリム済み';
    else trimButton.textContent=tuningSpeed?'尾翼を'+degrees(trimTarget)+'に調整':degrees(trimTarget)+' に合わせる';
    const caption=rule.querySelector('small');
    if (tuningSpeed) {
      caption.textContent=problem ? (reason==='lift'?'速度を上げる':'速度を変更') :
        warning?'揺れが収まりません':(ready?'滑空比 ':'トリム後 ')+glideRatio.toFixed(1)+' : 1';
      return;
    }
    const trim=trainerTrim(profile);
    const direction=trim ? Math.sign(trim.bodyShift) : 0;
    const state=ready?(warning?'揺れが増幅':'釣り合い'):reason==='stability'?'不安定':!trim?'揚力不足':direction>0?'機首下げ':'機首上げ';
    trimStatus.querySelector('strong').textContent=state;
    trimStatus.querySelector('small').textContent=draft.designSpeed.toFixed(1)+' m/s・乗員中央';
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
    const format=n=>isPosition(key)?position(n):fixed(n,step);
    const reading=key==='tailIncidence'?degrees(draft[key]).slice(0,-1):format(draft[key]);
    const suffix=isPosition(key)&&draft[key]===0?'':unit;
    slider.setAttribute('aria-valuetext',(key==='tailIncidence'?'標準比 ':'')+reading+' '+suffix);
    const rule=slider.parentElement;
    rule.style.setProperty('--progress',100*(draft[key]-min)/(max-min)+'%');
    rule.style.setProperty('--old',(previous[key]-min)/(max-min));
    rule.classList.toggle('changed',!isTrim(key) && draft[key]!==previous[key]);
    rule.querySelector('small').textContent=draft[key]===previous[key]?'':'変更前 '+format(previous[key]);
    dialog.querySelector('output').innerHTML=reading+' <small>'+suffix+'</small>';
    $('design-minus').disabled=draft[key]<=min;
    $('design-plus').disabled=draft[key]>=max;
    $('design-mass').textContent=profile.mass.toFixed(1)+' kg';
    $('design-flex').textContent=(loads.wing.leftTip*100).toFixed(0)+' cm';
    $('design-loading').textContent=loads.wingLoading.toFixed(2)+' kg/m²';
    $('design-cg').textContent=loads.cgPercent.toFixed(1)+'%';
    $('design-np').textContent=loads.npPercent.toFixed(1)+'%';
    $('design-margin').textContent=loads.margin.toFixed(1)+'%';
    $('design-margin').classList.toggle('unstable',loads.aftCgPercent>=loads.npPercent);
    $('design-stall').textContent=loads.stallSpeed.toFixed(1)+' m/s';
    const hint=designHint(key,profile,loads,previous);
    $('design-hint').textContent=part==='body'?balanceHint(profile,loads):hint;
    if (part==='body') rule.querySelector('small').textContent=hint;
    for(const [id,input] of Object.entries(paints)) {
      input.parentElement.hidden=!paintParts[part].includes(id);
      if(input.value!==draft.colors[id]) input.value=draft.colors[id];
    }
    showTrim(profile,rule);
    view(profile,loads,isTrim(key)?'trim':part,reset,load.checked);
  }
  function update(value) {
    const next=trainerDesign({...draft,[key]:value});
    if(draft[key]===next[key]) return;
    draft=next;
    render();
  }
  // Coarse finger movements can cross several hundredths of a degree.
  // Leave the step buttons and keyboard unsnapped for fine adjustments.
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
  for(const [id,sign] of [['minus',-1],['plus',1]]) {
    $('design-'+id).onclick=()=>{remember();update(draft[key]+sign*trainerSettings[key].step);};
  }
  $('design-reset').onclick=()=>{remember();draft=trainerDesign();select(key,true);};
  const drawHandles=designHandles(viewport,{select,update:value=>update(dragValue(value)),remember,state:()=>({key,part,draft})});
  function launchState() {
    const launch = $('launch');
    fly.disabled = launch.disabled || launch.textContent.includes('再読み込み');
    fly.textContent = fly.disabled ? launch.textContent : 'この機体で行く';
  }
  new MutationObserver(launchState).observe($('launch'),{attributes:true,childList:true});
  function open(shared) {
    previous = trainerDesign(read());
    draft = trainerDesign(shared??previous);
    $('design-title').textContent=shared?'共有された機体':'機体設計';
    history.length=0; undo.disabled=true; load.checked=false;
    dialog.showModal();
    syncPause();
    launchState();
    view ??= createView(viewport.querySelector('.design-touch'), drawHandles, select);
    select('span',true);
  }
  $('design-close').onclick = () => dialog.close();
  dialog.onclose = () => { guide.reset(); sliding=touching=false; syncPause(); };
  async function launchDesign() {
    fly.disabled = true;
    try {
      await apply(draft);
      dialog.close();
      $('viewer').focus({ preventScroll:true });
    } catch (error) {
      console.error(error);
      trimStatus.hidden=true;
      guide.reset();
      $('design-hint').hidden=false;
      $('design-hint').textContent = '機体を準備できませんでした';
    } finally { launchState(); }
  }
  const warn=preflightSheet(select,launchDesign);
  fly.onclick=()=>{
    const advice=preflightAdvice(aircraftProfile('custom',draft));
    if (advice) warn(advice);
    else launchDesign();
  };
  const actions = ['show-ranking','result-ranking'].map((id,index) => {
    const button = document.createElement('button');
    button.id = index ? 'redesign' : 'edit-design';
    button.textContent = index ? '再設計' : '機体を設計';
    button.setAttribute('aria-haspopup','dialog');
    button.onclick = () => open();
    $(id).after(button);
    return button;
  });
  return {
    input:viewport.querySelector('.design-touch'),panel:dialog.querySelector('.design-panel'),
    get open() { return dialog.open; },
    openDraft:open,
    show(custom,conditions='day-easy') {
      weather=conditions;
      $('show-ranking').hidden = custom;
      for (const button of actions) button.hidden = !custom;
    },
  };
}
