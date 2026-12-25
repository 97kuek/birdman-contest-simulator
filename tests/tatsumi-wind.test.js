import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gpsTrack, vaneAlpha, verticalAir } from '../analysis/tatsumi-wind.js';
import { attitude, bodyMotion } from '../src/domain/body-motion.js';
import { GRAVITY, RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' vs '+b);

test('迎角・横滑り角からの鉛直成分は左右の傾きで運動方程式と同じ向きになる',()=>{
  for(const bank of [-.13,0,.13]) {
    const state={pitch:.08,bank,heading:.7,u:0,v:0,w:0,p:0,q:0,r:0};
    const force={x:10,y:2,z:-.31};
    const w=bodyMotion(state,attitude(state),1,force).w+GRAVITY;
    const obs={...state,axial:force.x,beta:Math.atan2(force.y,force.x)};
    near(verticalAir(obs,Math.atan2(force.z,force.x)/rad),w);
  }
});

test('迎角計の回転補正は高度チャンネルなしで重心の上下流速を再現する',()=>{
  for(const q of [-.22,0,.19]) {
    const obs={axial:11,q,pitch:0,bank:0,beta:0,vane:Math.atan2(.15-q*.13,11-q*.571)/rad};
    near(verticalAir(obs,vaneAlpha(obs)),-.15);
  }
});

test('GPSをUTC更新単位に分ける。受信の遅れ・保持行・分の境界で移動距離を重複させない',()=>{
  const rows=[[59,0,0],[59,.8,0],[60,1.2,1],[61,2.2,2],[62,3.8,3]].map(([utc,time,i])=>
    ({utc,time,latitude:i/110950,longitude:0}));
  const fixes=gpsTrack(rows,.2);
  assert.equal(fixes.length,4);
  near(fixes[1].t,1);
  near(fixes[3].delay,.6);
  near(fixes[3].horizontal,1);
});
