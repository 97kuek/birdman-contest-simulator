import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupCaptions } from '../src/presentation/captions.js';

test('実況は本文のみを表示し、伴走艇からの助言は発話者を区別する', t => {
  const panel = { hidden: true }, text = {}, dialog = { open: false };
  const elements = { commentary: panel, 'commentary-text': text, 'source-dialog': dialog };
  globalThis.document = { getElementById: id => elements[id] };
  t.after(() => { delete globalThis.document; });
  const captions = setupCaptions();
  t.after(captions.clear);
  captions.show('離台');
  assert.equal(panel.hidden, false);
  assert.equal(text.textContent, '離台');
  captions.show('右へ', 2000, '伴走艇');
  assert.equal(text.textContent, '伴走艇　右へ');
  dialog.open = true;
  captions.show('着水');
  assert.equal(panel.hidden, true);
});

test('通過距離を強調し、直後の安全警告は通常の文に戻す',t=>{
  const attrs=new Set();
  const text={
    toggleAttribute(key,on){ if(on)attrs.add(key);else attrs.delete(key); },
    replaceChildren(...args){this.textContent=args.map(o=>o.textContent??o).join('');}
  };
  globalThis.document={createElement:()=>({}),getElementById:id=>id==='commentary-text'?text:{}};
  t.after(()=>{delete globalThis.document;});
  const captions=setupCaptions();
  t.after(captions.clear);
  captions.show('100 m 通過');
  assert.equal(text.textContent,'100 m 通過');
  assert.deepEqual([...attrs],['data-distance']);
  captions.show('岸が近づいています');
  assert.deepEqual([...attrs],['data-warning']);
});
