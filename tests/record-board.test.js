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
  assert.match(first.official, /2026年優勝記録 442\.99 m.*あと 0\.01 m/);
  const tie = fly(442.994);
  assert.equal(tie.title, '自己ベスト更新！');
  assert.match(tie.official, /2026年優勝記録タイ/);
  const winner = fly(443);
  assert.equal(winner.title, '優勝記録超え！');
  assert.match(winner.official, /442\.99 m.*歴代最高まであと 202\.15 m/);
  assert.match(fly(645.154).official, /歴代最高記録タイ/);
  const top = fly(645.16);
  assert.equal(top.title, '歴代最高記録超え！');
  assert.doesNotMatch(top.official, /あと/);
});

test('再読込後も同じ条件の自己ベストとの差を優先し、大会記録の達成は残す', t => {
  const fly = resultScreen(t, 500);
  const close = fly(499.994);
  assert.match(close.detail, /自己ベスト 500\.00 m.*あと 0\.01 m/);
  assert.match(close.official, /442\.99 m/);
  assert.doesNotMatch(close.official, /あと/);
  assert.match(fly(500).detail, /自己ベストタイ/);
  assert.match(fly(400, { aircraftId: 'qx25' }).official, /あと 42\.99 m/);
  assert.match(fly(400, { weather: 'day-hard' }).detail, /初記録/);
});

test('聯の記録は全ての輪の中心を通ると星がつき、滑空機の大会記録は表示しない', t => {
  resultScreen(t)(501);
  showRecordBoard({ kind: 'rings', frame: { course: { name: '沖への弧' }, seconds: 86.2, centers: 5, total: 5 } });
  const get = id => document.getElementById(id);
  assert.equal(get('record-official').hidden, true);
  assert.match(get('record-detail').textContent, /★ 全て中心/);
  assert.equal(get('result-value').textContent, '86.20');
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
  assert.equal(read('record-target'),'同じ設計で +58.10 m');
  assert.equal(read('record-detail'),'小雨・初級');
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
