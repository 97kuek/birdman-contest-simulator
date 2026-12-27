import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { trialVersion } from '../src/domain/time-trial.js';
import { dailyCourse, glideVersion } from '../src/domain/glide-rings.js';
import { onRequest } from '../functions/api/ranking.js';

function fixture(t, preview = true) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_ranking.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('../migrations/0002_pilots.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('../migrations/0003_trial_ghosts.sql',import.meta.url),'utf8'));
  t.after(() => db.close());
  let index = 0;
  const DB = {
    prepare(sql) {
      const query = db.prepare(sql);
      return { bind: (...params) => ({ all: () => ({ results: query.all(...params) }) }) };
    },
    batch: statements => statements.map(query => query.all()),
  };
  return async (aircraft, score, cookie = '', weather = 'day-easy', origin = 'https://example.com', nickname = cookie ? '飛行1' : '飛行' + (++index), version = 'v3',trace) => {
    const body = JSON.stringify({ score, nickname, version, trace });
    const url = 'https://example.com/api/ranking?aircraft=' + aircraft + '&weather=' + weather;
    const request = new Request(url, score === undefined ? { headers: { cookie } } : {
      method: 'POST', body, headers: { cookie, origin, 'Content-Type':'application/json', 'Content-Length': String(Buffer.byteLength(body)) },
    });
    return onRequest({ request, env: { DB, POWERED_PREVIEW: preview ? '1' : undefined } });
  };
}

test('D1はブラウザごとの最高距離だけを更新し、難易度別に機種と時間をまとめる', async t => {
  const send = fixture(t);
  const first = await send('ryukai',12000);
  const cookie = first.headers.get('Set-Cookie').split(';')[0];
  assert.equal((await send('ryukai',10000,cookie)).status,200);
  const { rows } = await (await send('ryukai',undefined,cookie)).json();
  assert.equal(rows[0].cm,12000);
  assert.equal(rows[0].mine,true);
  assert.equal(JSON.stringify(rows).includes(cookie.split('=')[1]),false);
  assert.equal((await (await send('ryukai',12001,cookie)).json()).rows.length,1);
  assert.equal((await (await send('qx25')).json()).rows[0].cm,12001);
  await send('qx25',13000,cookie,'night-easy');
  assert.deepEqual((await (await send('ryukai',undefined,cookie,'rain-easy')).json()).rows.map(r=>r.cm),[13000]);
  assert.deepEqual((await (await send('ryukai',undefined,cookie,'night-hard')).json()).rows,[]);
  for (let i=0;i<7;i++) await send('ren',4000-i);
  const times = await (await send('ren')).json();
  assert.deepEqual(times.rows.map(row => row.cs),[3994,3995,3996,3997,3998]);
  assert.equal(times.rows.some(row => row.mine),false);
});

test('無効な種目、範囲外の値、別サイトからの書き込みは受け付けない',async t => {
  const send = fixture(t);
  for (const [id,value] of [['unknown',2200],['ren',0],['ryukai',-30],['ren',3000.5],['qx25','1000']]) {
    assert.equal((await send(id,value)).status,400);
  }
  assert.equal((await send('ren',3000,'','day-easy','https://other.example')).status,403);
});

test('風の輪はコース別に記録し、コース1を既定とする', async t => {
  const send = fixture(t);
  const first = await send('ren',3400);
  const cookie = first.headers.get('Set-Cookie').split(';')[0];
  const board = (id,score,plane='ren') => send(plane,score,cookie,'day-easy&course='+id);
  assert.equal((await board(5,14200)).status,200);
  assert.equal((await (await board(5)).json()).rows[0].cs,14200);
  assert.equal((await (await board(1)).json()).rows[0].cs,3400);
  assert.equal((await board(5,3400)).status,400);
  assert.equal((await board(2,5000,'ryukai')).status,400);
  assert.equal((await board(6)).status,400);
});

test('名前はブラウザ単位。重複・名前変更・旧コースの投稿は別の記録を残さない', async t => {
  const send = fixture(t);
  const post = (nickname,cookie='',version='v3') => send('ren',5000,cookie,'day-easy',undefined,nickname,version);
  const saved = await post('翼Ａ');
  const cookie = saved.headers.get('Set-Cookie').split(';')[0];
  assert.equal((await post('翼a')).status,409);
  assert.equal((await post('別人',cookie)).status,409);
  assert.equal((await post('翼A',cookie,'v2')).status,400);
  assert.equal((await post('')).status,400);
  assert.equal((await post('<script>')).status,400);
  const data = await (await send('ren',undefined,cookie)).json();
  assert.equal(data.nickname,'翼A');
  assert.equal(data.rows.length,1);
  assert.equal(data.rows[0].nickname,'翼A');
  assert.equal((await (await send('qx25',undefined,cookie)).json()).nickname,'翼A');
});

test('公開環境では旧コースの取得・投稿を止め、滑空機の記録を受け付ける', async t => {
  const send = fixture(t,false);
  assert.equal((await send('ren')).status,404);
  assert.equal((await send('ren&course=5',15800)).status,404);
  assert.equal((await send('qx25',9000)).status,200);
  assert.equal((await send('ryukai')).status,200);
});

test('小雨の記録も同じ難易度に集計する',async t=>{
  const send=fixture(t,false);
  const saved=await send('ryukai',27310,'','rain-normal');
  assert.equal(saved.status,200);
  for(const weather of ['day-easy','night-easy','rain-hard']){
    const board=await send('ryukai',undefined,'',weather);
    assert.deepEqual((await board.json()).rows,[]);
  }
  const rain=await send('ryukai',undefined,'','night-normal');
  assert.equal((await rain.json()).rows[0].cm,27310);
});

test('朝と夕方の記録は難易度ごとにまとめる',async t=>{
  const send=fixture(t,false);
  for(const level of ['easy','normal','hard']){
    const first=await send('ryukai',21000,'','dawn-'+level);
    assert.equal(first.status,200);
    assert.deepEqual((await (await send('ryukai',undefined,'','sunset-'+level)).json()).rows.map(r=>r.cm),[21000]);
    assert.equal((await send('ryukai',22000,'','sunset-'+level)).status,200);
    const result=await send('ryukai',undefined,'','dawn-'+level);
    assert.deepEqual((await result.json()).rows.map(r=>r.cm),[22000,21000]);
  }
});

test('輪くぐりの点数は距離と別集計。難易度を超えた点と版違いを棄却',async t=>{
  const send=fixture(t,false);
  const post=(points,level='easy',version=glideVersion('day-'+level))=>{
    const {wind,date}=dailyCourse('day-'+level);
    return send('qx25&mode=rings&wind='+wind+'&date='+date,points,'','day-'+level,undefined,undefined,version);
  };
  for(const invalid of [0,99,121,361,400,234.5]) assert.equal((await post(invalid)).status,400);
  assert.equal((await post(330,'easy','v1')).status,400);
  assert.equal((await post(330,'easy','glide-v2')).status,400);
  assert.equal((await post(600,'hard')).status,200);
  await post(235);
  const result=await (await post(350)).json();
  assert.deepEqual(result.rows.map(row=>row.points),[350,235]);
  assert.deepEqual((await (await send('qx25')).json()).rows,[]);
});

test('日替わりは日本時間で切り替え、直前の飛行は前日分にだけ投稿できる',async t=>{
  const send=fixture(t,false);
  const midnight=Date.parse('2026-01-01T00:00:00+09:00');
  const clock=t.mock.method(Date,'now',()=>midnight+1000);
  const rank=(date,wind,points)=>send('qx25&mode=rings&date='+date+(wind==null?'':'&wind='+wind),points,'','day-hard',undefined,undefined,glideVersion('day-hard'));
  const today=dailyCourse('day-hard'), yesterday=dailyCourse('day-hard',midnight-1);
  for(const wind of [null,0,'',8,-1,1.5,'01',yesterday.wind]) assert.equal((await rank(today.date,wind,500)).status,400);
  assert.equal((await rank('2026-01-02',today.wind,500)).status,400);
  assert.equal((await rank(yesterday.date,yesterday.wind,550)).status,200);
  assert.equal((await rank(today.date,today.wind,575)).status,200);
  clock.mock.mockImplementation(()=>midnight+600000);
  assert.equal((await rank(yesterday.date,yesterday.wind,576)).status,410);
  for(const [{wind,date},score] of [[yesterday,550],[today,575]]) {
    const data=await (await rank(date,wind)).json();
    assert.deepEqual(data.rows.map(row=>row.points),[score]);
  }
  assert.equal((await send('ryukai&wind=1')).status,400);
  assert.equal((await send('ryukai&date='+today.date)).status,400);
});

test('聯の往復は旧コースと別集計し、同じ人の最短タイムを採用',async t=>{
  const send=fixture(t,false);
  const id='ren&mode=trial';
  const post=(score,cookie='',weather='day-easy')=>send(id,score,cookie,weather,undefined,'飛行1',trialVersion);
  assert.equal((await send(id,9150,'','day-easy',undefined,'旧記録','trial-v3')).status,400);
  const nu='nagoya&mode=trial';
  for (const plane of [id,nu]) {
    assert.equal((await send(plane,8800,'','day-easy',undefined,'旧記録','trial-v4')).status,400);
  }
  assert.equal((await send(nu,7850,'','day-easy',undefined,'名古屋',trialVersion)).status,200);
  assert.deepEqual((await (await send(nu)).json()).rows.map(r=>r.cs),[7850]);
  const saved=await post(9210);
  assert.equal(saved.status,200);
  const cookie=saved.headers.get('Set-Cookie').split(';')[0];
  await post(9150,cookie);
  await post(9200,cookie);
  assert.deepEqual((await (await send(id)).json()).rows.map(r=>r.cs),[9150]);
  assert.deepEqual((await (await send(id,undefined,cookie,'day-hard')).json()).rows,[]);
  assert.equal((await post(3000,cookie,'day-hard')).status,400);
  assert.equal((await send(id,9000)).status,400);
  assert.equal((await send(id+'&course=5')).status,400);
});

test('公開を選んだ聯のベストだけ対戦でき、別の天候や記録更新後のURLから取得できない',async t=>{
  const send=fixture(t,false),id='ren&mode=trial';
  const trace=new Array((90*2+1)*6).fill(0);
  const publish=(score,samples,cookie)=>send(id,score,cookie,'day-easy',undefined,'試走',trialVersion,samples);
  assert.equal((await publish(9000,[1])).status,400);
  const response=await publish(9000,trace);
  const cookie=response.headers.get('Set-Cookie').split(';')[0];
  const {rows:[row]}=await response.json();
  assert.ok(row.ghost && !row.trace);
  const url=id+'&ghost='+row.ghost;
  assert.equal((await send(url,undefined,'','night-easy')).status,404);
  await publish(9500,undefined,cookie);
  assert.deepEqual(await (await send(url)).json(),{score:90,trace});
  await publish(8999,undefined,cookie);
  assert.equal((await send(url)).status,404);
});
