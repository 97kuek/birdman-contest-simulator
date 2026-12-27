import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyCourse } from '../src/domain/glide-rings.js';
import { setupCompetition } from '../src/presentation/competition.js';

test('ランキングの読込に失敗しても端末記録と公開の選択肢を失わず、同じ条件で再取得できる',async t=>{
  const elements=new Map(), requests=[];
  const make=()=>({dataset:{},append(){},replaceChildren(){},showModal(){assert.ok(!this.open);this.open=true;}});
  const get=id=>{
    if(id==='courses') return null;
    if(!elements.has(id)) elements.set(id,make());
    return elements.get(id);
  };
  const original=globalThis.fetch;
  globalThis.document={baseURI:'https://example.com/',createElement:make,getElementById:get};
  globalThis.matchMedia=()=>({matches:true});
  globalThis.fetch=async (url,options)=>{
    requests.push([url.search,options.method??'GET']);
    if(requests.length===1) throw new Error('timeout');
    return Response.json({rows:[]});
  };
  t.after(()=>{delete globalThis.document;delete globalThis.matchMedia;globalThis.fetch=original;});
  const game=setupCompetition();
  game.configure({aircraftId:'qx25',weather:'night-normal',launch:{}});
  game.record(87.66,0);
  const button=get('result-ranking');
  await button.onclick({currentTarget:button});
  assert.equal(get('ranking-status').textContent,'端末の記録を表示中');
  assert.equal(get('ranking-retry').hidden,false);
  await get('ranking-retry').onclick();
  assert.equal(get('ranking-retry').hidden,true);
  assert.equal(get('publish-score').hidden,false);
  assert.match(get('submit-ranking').textContent,/87\.66 m/);
  assert.deepEqual(requests,Array(2).fill(['?aircraft=qx25&weather=night-normal','GET']));
  game.configure({aircraftId:'qx25',weather:'day-normal',activity:'rings',launch:{}});
  game.record(450,0);
  await button.onclick({currentTarget:button});
  assert.match(get('submit-ranking').textContent,/450 点/);
  const {wind,date}=dailyCourse('day-normal');
  assert.deepEqual(requests.at(-1),['?aircraft=qx25&weather=day-normal&mode=rings&date='+date+'&wind='+wind,'GET']);
  game.configure({aircraftId:'custom',weather:'day-normal',activity:'rings',launch:{}});
  game.record(433,0);
  await button.onclick({currentTarget:get('show-ranking')});
  assert.equal(requests.length,3);
  assert.equal(get('ranking-empty').hidden,true);
  assert.equal(get('publish-score').hidden,true);
});
