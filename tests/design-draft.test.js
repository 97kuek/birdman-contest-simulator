import { test } from 'node:test';
import assert from 'node:assert/strict';
import { designDraft } from '../src/application/design-draft.js';
import { trainerDesign } from '../src/domain/trainer.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { designLoads } from '../src/domain/aircraft-dynamics.js';
import { trainerTrim, trainerTailTrim } from '../src/domain/trainer-trim.js';
import { designExamples, readiness } from '../src/presentation/design-advice.js';

function storage() {
  const values=new Map([['custom.glider.v1','last launch']]);
  return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
}

test('編集のたびに最新の寸法・配色だけが復元され、破棄しても飛行済みの機体は変わらない',()=>{
  const store=storage();
  const drafts=designDraft(()=>store);
  assert.equal(drafts.open(),null);
  const first=trainerDesign({span:23});
  const next=trainerDesign({span:24,colors:{wing:'#006677'}});
  drafts.save(first);
  drafts.save(next);
  assert.deepEqual(drafts.open(),next);
  const reload=designDraft(()=>store);
  assert.deepEqual(reload.open(),next);
  drafts.clear(first);
  assert.deepEqual(reload.open(),next);
  reload.clear(next);
  assert.equal(drafts.open(),null);
  assert.equal(store.getItem('custom.glider.v1'),'last launch');
});

test('共有リンク初回は手元の下書きを保ち、共有機を編集した後は同じリンクからも再開できる',()=>{
  const store=storage();
  const drafts=designDraft(()=>store);
  const own=trainerDesign({span:24}), link=trainerDesign({span:26});
  const edited=trainerDesign({...link,seat:12});
  drafts.save(own);
  assert.equal(drafts.open(link),null);
  const reload=designDraft(()=>store);
  assert.deepEqual(reload.open(),own);
  drafts.save(edited);
  assert.deepEqual(reload.open(link),edited);
  assert.equal(reload.open(own),null);
  assert.deepEqual(reload.open(),edited);
});

test('壊れた下書きは使わず、保存不可の端末でも同じタブでは再開できる',()=>{
  const store=storage();
  store.setItem('custom.glider.draft.v1','{"code":"bad"}');
  assert.equal(designDraft(()=>store).open(),null);
  const drafts=designDraft(()=>{throw new Error('unavailable');});
  const d=trainerDesign({angle:6});
  assert.equal(drafts.save(d),false);
  assert.deepEqual(drafts.open(),d);
  drafts.clear(d);
  assert.equal(drafts.open(),null);
});

test('三つの設計方針は体重と配色を引き継ぎ、姿勢の安定・低速・無風での滑空距離に差が出る',()=>{
  for (const pilot of [40,48,85]) {
    const base=aircraftProfile('custom',{pilot,colors:{tip:'#aaffee'},seat:60,tailIncidence:5});
    const examples=designExamples(base);
    assert.equal(examples.length,3);
    const [stable,slow,far]=examples.map(({design})=>{
      assert.equal(design.pilot,pilot);
      assert.deepEqual(design.colors,base.trainer.colors);
      assert.deepEqual(trainerDesign(design),design);
      const p=aircraftProfile('custom',design);
      const loads=designLoads(p), trim=trainerTrim(p);
      assert.equal(readiness(p,loads,trim,trainerTailTrim(p)).level,'ready');
      return {...loads,...trim};
    });
    assert.ok(stable.margin>slow.margin && stable.margin>far.margin);
    assert.ok(slow.stallSpeed<far.stallSpeed && slow.speed<far.speed);
    assert.ok(far.glideRatio>slow.glideRatio && far.glideRatio>stable.glideRatio);
  }
});
