import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlightRecords } from '../src/application/flight-records.js';
import { showRecordBoard } from '../src/presentation/record-board.js';

function resultScreen(t, previousDistance) {
  const storage = new Map();
  const getStorage = () => ({
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  });
  if (previousDistance != null) new FlightRecords(getStorage).record({ weather: 'day-easy', distance: previousDistance });
  const records = new FlightRecords(getStorage);
  const elements = {};
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    getElementById: id => elements[id] ??= { dataset: {} },
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  });
  return (distance, options) => {
    const run = { weather: 'day-easy', distance, ...options };
    showRecordBoard({ kind: 'scored', run, score: records.record(run) });
    return {
      target: elements['record-target'].textContent,
      official: elements['record-official'].textContent,
      detail: elements['record-detail'].textContent,
      title: elements['result-heading'].textContent,
    };
  };
}

test('滑空機は採点と同じ精度で次の大会記録との差を示し、同距離ならタイとする', t => {
  const fly = resultScreen(t);
  const first = fly(442.984);
  assert.match(first.detail, /初記録/);
  assert.equal(first.target, '優勝記録まであと 0.01 m');
  const tie = fly(442.994);
  assert.equal(tie.title, '自己ベスト更新！');
  assert.match(tie.official, /2026年優勝記録タイ/);
  const winner = fly(443);
  assert.equal(winner.title, '優勝記録超え！');
  assert.match(winner.official, /442\.99 m/);
  assert.equal(winner.target,'500 mまであと 57.00 m');
  assert.match(fly(645.154).official, /歴代最高記録タイ/);
  const top = fly(645.16);
  assert.equal(top.title, '歴代最高記録超え！');
  assert.doesNotMatch(top.official, /あと/);
});

test('再読込後も同じ条件の自己ベストとの差を優先し、大会記録の達成は残す', t => {
  const fly = resultScreen(t, 500);
  const close = fly(499.994);
  assert.equal(close.target,'500 mまであと 0.01 m');
  assert.match(close.official, /442\.99 m/);
  assert.doesNotMatch(close.official, /あと/);
  assert.match(fly(500).detail, /自己ベストタイ.*前回比/);
  assert.match(fly(400, { aircraftId: 'qx25' }).target, /あと 42\.99 m/);
  assert.match(fly(400, { weather: 'day-hard' }).detail, /初記録/);
});

test('聯は完走タイムにひとことだけ添え、対戦なら相手との差を優先する', t => {
  resultScreen(t)(501);
  const frame = {course:{name:'200 m 往復',trial:true},seconds:86.2,delta:-3.12};
  const get = id => document.getElementById(id);
  showRecordBoard({kind:'trial',frame});
  assert.equal(get('record-official').hidden, true);
  assert.equal(get('record-detail').textContent, '');
  assert.equal(get('result-heading').textContent, '自己ベスト更新！');
  assert.equal(get('record-target').textContent, '80 秒まであと 6.20 秒');
  assert.equal(get('result-value').textContent, '86.20');
  showRecordBoard({kind:'trial',frame:{...frame,rival:{score:87}}});
  assert.equal(get('record-target').textContent,'0.80 秒差で勝利！');
});

test('TTは表示タイムから最も近い目標を出す。途中着水で前の祝福やタイム差を残さない', t => {
  resultScreen(t)(501);
  const get = id => document.getElementById(id);
  const frame = {course:{name:'200 m 往復',trial:true},seconds:100.88};
  const run = extra => {
    showRecordBoard({kind:'trial',frame:{...frame,...extra}});
    return get('record-target').textContent;
  };
  assert.equal(run({}),'100 秒まであと 0.88 秒');
  assert.equal(get('record-board').dataset.highlight,'');
  assert.equal(run({delta:.13}),'自己ベストまであと 0.13 秒');
  assert.equal(run({seconds:90,delta:.002}),'80 秒まであと 10.00 秒');
  assert.equal(get('result-heading').textContent,'自己ベストタイ');
  run({delta:-1,sprintFinish:true,rounding:30});
  assert.equal(get('record-board').dataset.highlight,'perfect');
  showRecordBoard({kind:'miss',frame:{...frame,leg:'復路',advice:'復路で着水　早めに機首を上げよう'}});
  assert.equal(get('record-board').dataset.highlight,'');
  assert.equal(get('result-heading').textContent,'復路で着水');
  assert.equal(get('record-detail').textContent,'早めに機首を上げよう');
  assert.equal(get('record-target').hidden,true);
  assert.equal(get('result-unit').hidden,true);
});

test('自作機は離台直後の姿勢と前回比を同じ行で比べられる', t => {
  const fly = resultScreen(t);
  const aircraftId = 'custom';
  const first = fly(38.99,{ aircraftId,pitchAtTwoSeconds:-17.6 });
  assert.equal(first.official,'離台2秒後 機首下げ 17.6°');
  assert.equal(fly(180,{ aircraftId,pitchAtTwoSeconds:1.23 }).official,'離台2秒後 機首上げ 1.2° ／ 前回比 +141.01 m');
  assert.equal(fly(12,{ aircraftId }).official,'前回比 -168.00 m');
  assert.equal(fly(56,{ aircraftId,stallAt:4.18,pitchAtTwoSeconds:.24 }).official,
    '離台4.2秒後 失速域に進入 ／ 前回比 +44.00 m');
});

test('別機体の前回記録を下回っても同じ設計での上達が見える',t=>{
  resultScreen(t);
  const run={aircraftId:'custom',weather:'rain-easy',distance:218.09};
  const score={personal:'below',metres:'218.09',best:23868,change:-2059,
    skills:{manual:true,pull:1.3,cruise:4.1,low:18},
    trial:{improvement:5810,delta:{text:'尾翼角 −0.25° → 0°'},change:-2059},
    note:'序盤の降下から姿勢を立て直しました'};
  showRecordBoard({kind:'scored',run,score});
  const read=id=>document.getElementById(id).textContent;
  assert.match(read('result-heading'),/この設計のベスト更新/);
  assert.equal(read('record-target'),'自己ベストまであと 20.59 m');
  assert.equal(read('record-detail'),'同じ設計で +58.10 m');
  assert.equal(read('record-official'),'');
});

test('初回の自作機は次の目標を一つに絞り、分析はリプレイに残す', t => {
  resultScreen(t);
  const run={weather:'rain-easy',distance:247.74,aircraftId:'custom'};
  const score={metres:'247.74',best:24774,personal:'first',review:{},skills:{debrief:'離台の分析'}};
  showRecordBoard({kind:'scored',run,score});
  assert.equal(document.getElementById('record-target').textContent,'300 mまであと 52.26 m');
  assert.equal(document.getElementById('record-official').hidden,true);
  assert.doesNotMatch(document.getElementById('record-detail').textContent,/離台|あと/);
  assert.equal(document.getElementById('result-replay').hidden,false);
});

test('大会記録超えと自己ベスト更新が重なっても、前回比と最寄りの目標を残す',t=>{
  resultScreen(t);
  const records=new FlightRecords(()=>null);
  const fly=distance=>{
    const run={weather:'day-easy',aircraftId:'ryukai',distance};
    const score=records.record(run);
    score.review={};
    showRecordBoard({kind:'scored',run,score});
    return id=>document.getElementById('record-'+id).textContent;
  };
  fly(440);
  const win=fly(445);
  assert.match(win('detail'),/前回比 \+5\.00 m/);
  assert.equal(win('target'),'500 mまであと 55.00 m');
  assert.doesNotMatch(win('official'),/まであと/);
  fly(302);
  assert.equal(fly(299.8)('target'),'300 mまであと 0.20 m');
  assert.equal(fly(442.97)('target'),'優勝記録まであと 0.02 m');
  assert.equal(fly(646)('target'),'700 mまであと 54.00 m');
  assert.match(fly(647)('detail'),/前回比 \+1\.00 m/);
});
