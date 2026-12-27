import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindAircraftPicker} from '../src/presentation/aircraft-picker.js';

function fixture(t) {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id,{getAttribute(){},setAttribute(){},click(){if(!this.disabled) this.onclick();}});
    return elements.get(id);
  };
  const card = Object.assign(new EventTarget(),{dataset:{},setPointerCapture(){}});
  t.after(()=>{delete globalThis.document;delete globalThis.window;delete globalThis.matchMedia;});
  globalThis.document = {getElementById:element,querySelector:()=>card};
  globalThis.window = new EventTarget();
  globalThis.matchMedia = ()=>({matches:false});
  return {element,card};
}

test('聯の読み込み中は種目変更とランキングを止め、成功時も失敗時も操作を戻す',async t=>{
  const {element}=fixture(t);
  let pending;
  bindAircraftPicker('ryukai',()=>true,id=>{
    assert.equal(id,'ren');
    return pending.promise;
  });
  const controls=['mode-distance','mode-rings','show-ranking'].map(element);
  for (const success of [false,true]) {
    pending=Promise.withResolvers();
    const switching=element('aircraft-prev').onclick();
    for(const control of controls) assert.equal(control.disabled,true);
    pending.resolve(success);
    await switching;
    for(const control of controls) assert.equal(control.disabled,false);
    assert.equal(element('aircraft-name').textContent,success?'聯':'竜海');
    assert.equal(element('aircraft-trait').hidden,!success);
    if(success) assert.match(element('aircraft-trait').textContent,/持久力/);
  }
  bindAircraftPicker('nagoya',()=>true,()=>true);
  assert.match(element('aircraft-trait').textContent,/切り返し/);
  assert.match(element('turn-tip').textContent,/短く/);
});

test('機体名の左右スワイプは1機ずつ切り替え、短い操作・縦移動・読み込み中の連打は無視する',async t=>{
  const {element,card}=fixture(t);
  const selected = [];
  const refresh=bindAircraftPicker('ryukai',()=>true,id=>{selected.push(id);return true;});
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
  refresh(true);
  swipe(100,0);
  await Promise.resolve();
  swipe(-100,0);
  await Promise.resolve();
  assert.deepEqual(selected,['qx25','ryukai','qx25','ryukai']);
  refresh(true,'custom');
  assert.equal(element('aircraft-name').textContent,'自作機');
  swipe(100,0);
  await Promise.resolve();
  assert.equal(element('aircraft-name').textContent,'QX-25');
});
