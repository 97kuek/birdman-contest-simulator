import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeTrialRace, trialFor, trialNavigation } from '../src/domain/time-trial.js';
import { turnForecast, arcPoint } from '../src/domain/trial-turn.js';
import { trialEvents } from '../src/application/trial-events.js';
import { trialGuidance } from '../src/application/trial-guidance.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

const route=trialFor('day-easy');
const arc={
  courseId:route.id, courseLeg:1, turnSide:-1, forward:300, right:85,
  track:170*rad, groundSpeed:8, bank:8*rad, bottomHeight:4,
};
const forecast=(id,changes={})=>{
  const s={...arc,...changes};
  return trialGuidance(id,s,trialNavigation(s),route);
};

function boatman(id,sign=1) {
  const next=trialEvents(id);
  const tell=(t,changes)=>{
    const s={...arc,t,...changes};
    for(const key of ['turnSide','approachSide','track','right','bank','rudderDeg','rollRate'])
      if(s[key]) s[key]*=sign;
    return next(s,trialNavigation(s),()=>null);
  };
  assert.equal(tell(1,{turnSide:0,forward:68}).cue,'start');
  return tell;
}

test('GPS予測は水平時に対地進路と一致し、旋回では風を機体と一緒に回さない',()=>{
  const s={track:0,heading:0,forward:13,right:7,bank:0,groundSpeed:8,crosswind:2};
  const f=turnForecast('ren',s);
  assert.deepEqual(arcPoint(f,s,5),{right:7,forward:53});
  s.bank=Math.atan(Math.PI/(2*10*f.omega));
  // Integrated air arc for 90 degrees, plus 10 s of drift to the left.
  const end=arcPoint(f,s,10);
  assert.ok(Math.abs(end.right-(7+10*20/Math.PI-20))<1e-8);
  assert.ok(Math.abs(end.forward-(13+6*20/Math.PI))<1e-8);
  const other=arcPoint(turnForecast('ren',{...s,crosswind:-2}),{...s,bank:-s.bank},10);
  assert.ok(Math.abs(other.right+end.right-14)<1e-8);
  assert.equal(end.forward,other.forward);
});

test('同じ速度と進入位置なら聯に先に旋回を促す。ホーンはポール通過時に一度だけ',()=>{
  for(const sign of [-1,1]) {
    const ren=boatman('ren',sign), nu=boatman('nagoya',sign);
    const entry={turnSide:0,approachSide:-1,track:0,bank:0,right:-56,forward:248};
    const cue=ren(40,entry);
    assert.equal(cue.cue,'prepare');
    assert.equal(Math.sign(cue.pan),sign);
    assert.equal(nu(40,entry),undefined);
    assert.equal(nu(41,{...entry,forward:256}).title,cue.title);
    const passed={forward:266,track:0,bank:3*rad,right:-56};
    const horn=ren(42,passed);
    assert.equal(horn.cue,'turn');
    assert.equal(horn.title,'');
    assert.equal(ren(42.1,passed),undefined);
  }
  assert.equal(forecast('ren',{turnSide:0,track:0,bank:0,right:-4,forward:260}).ready,false);
});

test('安全なラインなら旋回前に外へ寄せず、ポールに近いときだけ進入位置を整える',()=>{
  for(const sign of [-1,1]) {
    const entry={turnSide:0,approachSide:-1,track:0,bank:0,right:-30,forward:185};
    const clear=boatman('ren',sign);
    assert.equal(clear(20,entry).cue,'split');
    const near=boatman('ren',sign);
    const cue=near(20,{...entry,right:-5});
    assert.equal(cue.direction,-sign);
    assert.equal(cue.title,sign>0?'左に寄せて！':'右に寄せて！');
  }
});

test('ブイに近い進入でも直前に旋回と逆向きの指示を挟まない',()=>{
  for(const sign of [1,-1]){
    const tell=boatman('ren',sign);
    const near={turnSide:0,approachSide:-1,track:0,bank:0,right:-12};
    assert.equal(tell(22,{...near,forward:208}).cue,'prepare');
    assert.equal(tell(29,{...near,forward:263}),undefined);
    const horn=tell(29.4,{...near,forward:266,turnSide:-1});
    assert.equal(horn.cue,'turn');
    assert.equal(horn.title,sign===1?'右に回ろう！':'左に回ろう！');
  }
});

test('同じ傾きでも水平復帰に時間のかかる聯が先に逆舵。位置・速度・操舵で予測が動く',()=>{
  assert.equal(forecast('ren').level,true);
  assert.equal(forecast('nagoya').level,false);
  assert.equal(forecast('nagoya',{track:175*rad}).level,true);
  assert.equal(forecast('ren',{right:120}).level,false);
  assert.equal(forecast('ren',{groundSpeed:10}).level,false);
  assert.equal(forecast('nagoya',{rudderDeg:12.5,rollRate:3*rad}).level,true);
  assert.equal(forecast('ren',{right:-20}).level,false);
  for(const sign of [-1,1]){
    const tell=boatman('ren',sign);
    assert.equal(tell(40,{right:-55,track:0,bank:0}).cue,'turn');
    const exit=tell(65,{});
    assert.equal(exit.cue,'level');
    assert.equal(exit.title,(sign===1?'左':'右')+'に戻して青旗へ！');
    assert.equal(Math.sign(exit.pan),-sign);
    assert.equal(tell(66,{rudderDeg:-12,rollRate:-2*rad}),undefined);
  }
});

test('帰路が膨らむ旋回を褒めず、すでに切り足しているときは指示を重ねない',()=>{
  const entry={forward:267,right:-52,track:0,bank:0};
  const wide={right:138,bank:6*rad,groundSpeed:10,track:121*rad};
  const tight={right:67,bank:10*rad,groundSpeed:9,track:121*rad};
  const tell=boatman('nagoya');
  tell(40,entry);
  assert.equal(tell(59,wide).cue,'half');
  assert.equal(tell(60,wide).title,'もう少し右へ');
  for (const t of [62,64,66,68]) assert.equal(tell(t,wide),undefined);
  assert.equal(tell(70,{...wide,rudderDeg:12}),undefined);
  assert.equal(tell(73,tight),undefined);
  assert.equal(tell(75,tight).cue,'steady');
  assert.equal(tell(78,tight),undefined);
});

test('大回りでコース外に向かうときは直線の小修正で舵を離させない',()=>{
  for(const sign of [-1,1])for(const id of ['ren','nagoya']) {
    const tell=boatman(id,sign);
    tell(40,{right:-55,track:0,bank:0});
    const cue=tell(65,{right:153,bank:3*rad,groundSpeed:9,track:128*rad});
    assert.match(cue.title,/内側/);
    assert.equal(cue.direction,sign);
    assert.equal(cue.aim,sign*(id==='nagoya'?8:6));
  }
});

test('終盤の舵を切っている間は残り距離でボートマンの合図を遮らない',()=>{
  const tell=boatman('ren');
  const s={courseLeg:2,splits:[{},{score:70}],right:-120,forward:route.line+63,track:-156*rad,bank:0};
  tell(70,s);
  assert.equal(tell(74,s).direction,-1);
  assert.equal(tell(76.2,{...s,right:-128,forward:route.line+45,rudderDeg:-12,bank:-2*rad}),undefined);
});

test('復路の青旗は現在の接線よりも水平に戻した後の到達位置で修正を判定する',()=>{
  const s={courseLeg:2,splits:[{},{score:70}],right:119,forward:260,track:175*rad,bank:10*rad};
  assert.equal(trialNavigation({...arc,...s}).through,false);
  assert.equal(forecast('ren',s).through,true);
  const tell=boatman('ren');
  assert.equal(tell(70,s).cue,'return');
  assert.equal(tell(72,s).cue,'level');
  assert.equal(tell(74,{...s,rudderDeg:-12,rollRate:-2*rad}),undefined);
  const near=forecast('ren',{...s,forward:route.line+2});
  assert.ok(near.gateSeconds>0 && near.gateSeconds<.4);
  assert.ok(Math.abs(near.gate-s.right)<1);
});

test('上級で最後の80 mに進入側を変えても、実際の通過側を案内し旋回中は逆転しない',()=>{
  const hard=trialFor('day-hard');
  for(const id of ['nagoya','ren'])for(const side of [-1,1]) {
    const race=timeTrialRace(hard), next=trialEvents(id);
    const point=(forward,x)=>({forward,right:x*side});
    race.step(point(149,-40),point(151,-40),19,20);
    const tell=(t,forward,x,track=0)=>{
      const s={...race.snapshot(),...point(forward,x),t,track:side*track*rad,
        groundSpeed:8,bottomHeight:6,bank:0};
      return next(s,trialNavigation(s),()=>null);
    };
    assert.equal(tell(20,151,-40).cue,'start');
    race.step(point(569,-28),point(585,-4),80,84);
    race.step(point(585,-4),point(600,16),84,88);
    assert.equal(race.snapshot().approachSide,side);
    const turn=side>0?'左':'右';
    const cue=tell(88,600,16,44);
    assert.equal(cue.title,'ポールを'+turn+'に見て！');
    assert.equal(Math.sign(cue.pan),-side);
    race.step(point(648,48),point(652,48),95,96);
    const at=tell(96,652,48);
    assert.equal(at.title,turn+'に回ろう！');
    assert.equal(Math.sign(at.pan),-side);
    const far={...race.snapshot(),...point(693,-24),track:-side*100*rad};
    assert.equal(trialNavigation(far).side,side);
  }
});

test('中心線付近は横風込みの対地進路で判断し、古い進入側へ切り返させない',()=>{
  for(const side of [-1,1]) {
    const s={...arc,turnSide:0,approachSide:-side,forward:240,right:-3*side,track:side*38*rad};
    assert.equal(trialNavigation(s).side,side);
    assert.equal(trialNavigation({...s,track:0}).side,-side);
    assert.equal(trialNavigation({...s,right:side*5,track:0}).side,side);
  }
});

test('上級の長い直線で横流れを早めに知らせ、突風による小さい傾きには反応しない',()=>{
  for(const id of ['ren','nagoya'])for(const sign of [-1,1]){
    const tell=boatman(id,sign);
    const s={courseId:'tt',turnSide:0,approachSide:-1,forward:230,right:-65,bank:0};
    const cue=tell(46,{...s,track:-15*rad});
    assert.equal(cue.title,sign===1?'右へ少し':'左へ少し');
    assert.equal(tell(47,{...s,track:-14*rad,rudderDeg:12}),undefined);
    assert.equal(tell(49,{...s,track:0,bank:3*rad}).title,sign===1?'左に戻して水平に！':'右に戻して水平に！');
    assert.equal(tell(59,{...s,track:0,bank:3*rad}),undefined);
  }
});

test('スタートと復路の旗の外れは機首基準で逆方向。修正中の傾きには逆舵を促さない',()=>{
  for(const sign of [-1,1]) {
    const next=trialEvents('ren');
    const s={...arc,courseLeg:0,forward:10,right:sign*145,track:0,bank:0,t:4,turnSide:0};
    assert.equal(Math.sign(next(s,trialNavigation(s)).pan),-sign);
    const tell=boatman('ren',sign);
    const home={courseLeg:2,splits:[{},{score:71}],forward:260,right:-54,track:-140*rad,bank:-5*rad};
    assert.equal(tell(71,home).cue,'return');
    assert.equal(tell(74,home),undefined);
    assert.equal(Math.sign(tell(77,{...home,bank:0}).pan),-sign);
  }
});

test('大きすぎる傾きは方向転換と区別し、翼が低いときはホーンと同時に水平復帰を優先',()=>{
  for(const sign of [-1,1]){
    const tell=boatman('nagoya',sign);
    const s={right:-52,track:30*rad,bank:14*rad};
    const at=tell(40,{...s,bottomHeight:1});
    assert.equal(at.cue,'turn');
    assert.match(at.title,/水平/);
    assert.equal(tell(40.5,{...s,bottomHeight:1}),undefined);
    assert.equal(tell(44,s).title,'傾きをゆるめて！');
    assert.equal(tell(47,{...s,rudderDeg:-12}),undefined);
  }
});

test('青旗直前で安全に通過できる降下なら引き起こしを促さず、旗の手前に落ちる場合だけ警告する',()=>{
  for(const id of ['ren','nagoya']){
    const tell=boatman(id);
    const s={courseLeg:2,splits:[{},{score:71}],forward:route.line+6,right:0,track:Math.PI,bank:0,
      bottomHeight:4.4,verticalSpeed:-2.5,groundSpeed:9};
    assert.equal(tell(71,{...s,forward:route.buoy}).cue,'return');
    assert.equal(tell(94,s),undefined);
    assert.equal(tell(94.1,{...s,bottomHeight:1}).voice,'raise');
    assert.equal(tell(94.2,{...s,bottomHeight:.85}),undefined);
    assert.equal(tell(94.7,{...s,courseLeg:3}).cue,'land');
  }
});

test('温存中に高度を失ったら巡航を促し、降下時に加速を勧めない',()=>{
  const tell=boatman('ren');
  const s={courseLeg:2,splits:[{},{score:71}],forward:170,right:0,track:Math.PI,bank:0,
    bottomHeight:1.8,verticalSpeed:-.16,reserve:4000,effort:100};
  assert.equal(tell(71,s).cue,'return');
  const cruise=tell(74,s);
  assert.equal(cruise.title,'巡航に戻そう！');
  assert.equal(cruise.pedal,'cruise');
  assert.equal(cruise.voice,undefined);
  const raise=tell(76,{...s,effort:203,verticalSpeed:-.6});
  assert.equal(raise.title,'低い！ 機首を上げて');
  assert.equal(raise.voice,'raise');
  assert.equal(tell(79,{...s,effort:203,verticalSpeed:-.6}),undefined);
});

test('水平でも同じ側に戻りそうなら注意し、すでに反対側へ抜ける進路なら誤警告しない',()=>{
  for(const sign of [-1,1]){
    const tell=boatman('ren',sign);
    assert.equal(tell(40,{forward:266,right:-66,track:0,bank:6*rad}).title,'いい進入！');
    const inside={right:-20,forward:298,track:175*rad,bank:0};
    const warning=tell(57,inside);
    assert.equal(warning.title,'ポールの反対側へ！');
    assert.equal(Math.sign(warning.pan),-sign);
    assert.notEqual(tell(61,{...inside,track:120*rad})?.title,warning.title);
  }
});
