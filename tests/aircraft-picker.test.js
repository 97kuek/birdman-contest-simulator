import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindAircraftPicker} from '../src/presentation/aircraft-picker.js';

function fixture(t) {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id,{
      dataset:{}, attributes:{}, matches:()=>false,
      getAttribute(key){return this.attributes[key];},
      setAttribute(key,value){this.attributes[key]=value;},
      removeAttribute(key){delete this.attributes[key];},
      focus(){document.activeElement=this;this.onfocus?.();},
      click(){if(!this.disabled) return this.onclick();}
    });
    return elements.get(id);
  };
  const card = Object.assign(new EventTarget(),{dataset:{},setPointerCapture(){}});
  t.after(()=>{delete globalThis.document;delete globalThis.window;delete globalThis.matchMedia;});
  globalThis.document = Object.assign(new EventTarget(),{
    getElementById:element,querySelector:query=>query==='.aircraft-card'?card:null
  });
  globalThis.window = new EventTarget();
  globalThis.matchMedia = ()=>({matches:false});
  for (const [id,key] of [['aircraft-prev','ArrowLeft'],['aircraft-next','ArrowRight'],['division-back','Escape'],
    ['choose-glider','ArrowUp'],['choose-powered','ArrowDown']]) {
    element(id).setAttribute('aria-keyshortcuts',key);
  }
  return {element,card};
}

test('種目選択からは部門ごとの2機を直接切り替え、戻っても選択が残る',async t=>{
  const {element}=fixture(t);
  const selected=[];
  bindAircraftPicker('ryukai',()=>true,id=>{selected.push(id);return true;});
  const home=element('division-menu'), first=element('aircraft-prev'), second=element('aircraft-next');
  const back=element('division-back');
  assert.equal(home.hidden,false);
  assert.equal(document.title,'びわ湖グライド');
  assert.equal(element('setup-scroll').inert, true);
  assert.equal(element('setup-launch').inert, true);
  assert.equal(home.dataset.aircraft, 'ryukai');
  element('choose-powered').onpointermove({pointerType:'mouse'});
  assert.equal(home.dataset.preview,'powered');
  assert.equal(home.dataset.aircraft, 'nagoya');
  assert.deepEqual(selected,[]);
  element('choose-glider').onpointerdown();
  assert.equal(home.dataset.preview,'glider');
  await element('choose-glider').click();
  assert.equal(home.hidden,true);
  assert.equal(element('setup-scroll').inert, false);
  assert.equal(element('setup-launch').inert, false);
  assert.deepEqual([first.textContent,second.textContent],['竜海','QX-25']);
  assert.equal(first.getAttribute('aria-pressed'),'true');
  await second.click();
  assert.equal(second.getAttribute('aria-pressed'),'true');
  back.click();
  assert.equal(home.hidden,false);
  assert.equal(home.dataset.aircraft, 'qx25');
  assert.equal(document.activeElement,element('choose-glider'));
  await element('choose-powered').click();
  assert.equal(element('create-glider').hidden,true);
  assert.deepEqual([first.textContent,second.textContent],['名大TT','聯']);
  assert.match(first.dataset.trait,/切り返し/);
  assert.match(element('turn-tip').textContent,/短く/);
  assert.match(second.dataset.trait,/持久力/);
  await second.click();
  assert.match(element('turn-tip').textContent,/早めに/);
  back.click();
  assert.equal(home.dataset.aircraft, 'ren');
  element('choose-glider').onpointermove({pointerType:'mouse'});
  assert.equal(home.dataset.aircraft, 'qx25');
  await element('choose-glider').click();
  assert.equal(element('create-glider').hidden,false);
  assert.equal(second.getAttribute('aria-pressed'),'true');
  back.click();
  await element('choose-powered').click();
  assert.deepEqual(selected,['qx25','nagoya','ren','qx25','ren']);
});

test('マウスとキーを切り替えても決定先はプレビューと一致し、操作音は切り替えごとに一度だけ',async t=>{
  const {element}=fixture(t);
  const changes=[];
  document.addEventListener('division-preview',event=>changes.push(event.detail));
  bindAircraftPicker('ryukai',()=>true,()=>true);
  const up = element('choose-glider'), down = element('choose-powered');
  window.dispatchEvent(Object.assign(new Event('keydown'),{key:'ArrowDown'}));
  assert.equal(document.activeElement, down);
  up.onpointermove({pointerType:'mouse'});
  up.onpointermove({pointerType:'mouse'});
  assert.equal(document.activeElement, up);
  await document.activeElement.click();
  assert.equal(element('aircraft-name').textContent, '竜海');
  element('division-back').click();
  down.onpointermove({pointerType:'touch'});
  assert.equal(document.activeElement, up);
  down.onpointerdown();
  down.focus();
  await down.click();
  assert.equal(element('aircraft-name').textContent, '名大TT');
  element('division-back').click();
  assert.deepEqual(changes,['powered','glider']);
});

test('種目選択の矢印キーは機体を読み込まず、機体選択では直接選び、Escで種目に戻る',async t=>{
  const {element}=fixture(t);
  const selected=[];
  bindAircraftPicker('ryukai',()=>true,id=>{selected.push(id);return true;});
  const key=key=>window.dispatchEvent(Object.assign(new Event('keydown'),{key}));
  key('ArrowDown');
  assert.equal(element('division-menu').dataset.preview,'powered');
  key('ArrowUp');
  assert.equal(element('division-menu').dataset.preview,'glider');
  key('ArrowRight');
  assert.equal(document.activeElement,element('choose-powered'));
  assert.deepEqual(selected,[]);
  await document.activeElement.click();
  key('ArrowUp');
  assert.equal(element('division-menu').dataset.preview,'powered');
  key('ArrowRight');
  await Promise.resolve();
  assert.deepEqual(selected,['nagoya','ren']);
  key('Escape');
  assert.equal(element('division-menu').hidden,false);
  assert.equal(document.activeElement,element('choose-powered'));
});

test('機体の読み込み中は種目変更とランキングを止め、失敗したら元の画面でやり直せる',async t=>{
  const {element}=fixture(t);
  let pending;
  bindAircraftPicker('ryukai',()=>true,id=>{
    assert.equal(id,'nagoya');
    return pending.promise;
  });
  const controls=['mode-distance','mode-rings','show-ranking','division-back','choose-glider','choose-powered'].map(element);
  const opening=element('choose-powered');
  for (const success of [false,true]) {
    pending=Promise.withResolvers();
    const switching=opening.click();
    for(const control of controls) assert.equal(control.disabled,true);
    assert.equal(opening.getAttribute('aria-busy'),'true');
    pending.resolve(success);
    await switching;
    for(const control of controls) assert.equal(control.disabled,false);
    assert.equal(opening.getAttribute('aria-busy'),undefined);
    assert.equal(element('division-menu').hidden,success);
    assert.equal(element('aircraft-name').textContent,success?'名大TT':'竜海');
  }
});

test('機体名の左右スワイプは1機ずつ切り替え、短い操作・縦移動・読み込み中の連打は無視する',async t=>{
  const {element,card}=fixture(t);
  const selected = [];
  const refresh=bindAircraftPicker('ryukai',()=>true,id=>{selected.push(id);return true;},true);
  assert.equal(element('division-menu').hidden,true);
  function swipe(x,y) {
    for (const type of ['pointerdown','pointerup']) {
      const up = type === 'pointerup';
      card.dispatchEvent(Object.assign(new Event(type),{
        pointerId:1,isPrimary:true,pointerType:'touch',clientX:up?x:0,clientY:up?y:0
      }));
    }
  }
  swipe(15,1);
  swipe(-35,60);
  assert.deepEqual(selected,[]);
  swipe(-80,7);
  swipe(-80,7);
  await Promise.resolve();
  assert.equal(element('aircraft-name').textContent,'QX-25');
  swipe(100,0);
  await Promise.resolve();
  assert.deepEqual(selected,['qx25','ryukai']);
  // Ignore the native click the browser emits after pointerup.
  element('aircraft-next').onclick({detail:1});
  assert.deepEqual(selected,['qx25','ryukai']);
  swipe(100,0);
  await Promise.resolve();
  swipe(-100,0);
  await Promise.resolve();
  assert.deepEqual(selected,['qx25','ryukai','qx25','ryukai']);
  refresh('custom');
  assert.equal(element('aircraft-name').hidden,false);
  for (const id of ['aircraft-prev','aircraft-next']) assert.equal(element(id).getAttribute('aria-pressed'),'false');
  assert.equal(element('aircraft-name').textContent,'自作機');
  swipe(100,0);
  await Promise.resolve();
  assert.equal(element('aircraft-name').textContent,'QX-25');
});
