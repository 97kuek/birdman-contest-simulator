import test from 'node:test';
import assert from 'node:assert/strict';
import { nextTarget } from '../src/presentation/record-board.js';
import { instrumentCue } from '../src/presentation/flight-sound.js';
import { marshalLaunch } from '../src/rendering/regatta.js';

test('次の目標は最寄りの百メートル、自己記録、大会記録から選び、自作機を区別する',()=>{
  assert.equal(nextTarget(26002,26002,false),'300 mまであと 39.98 m');
  assert.equal(nextTarget(26002,28504,false),'自己ベストまであと 25.02 m');
  assert.equal(nextTarget(40000,40000,false),'優勝記録まであと 42.99 m');
  assert.equal(nextTarget(40000,40000,true),'500 mまであと 100.00 m');
  assert.equal(nextTarget(64515,64515,false),'700 mまであと 54.85 m');
});

test('電子音は巡航中に鳴らず、速度逸脱よりも低高度と失速を優先する',()=>{
  const reading={cruise:9.5,airspeed:9.8,toneHz:880,intervalSeconds:.22};
  assert.equal(instrumentCue(reading,4),undefined);
  assert.equal(instrumentCue({...reading,airspeed:7},1),undefined);
  assert.deepEqual(instrumentCue({...reading,airspeed:7},4),[440,3.6]);
  assert.deepEqual(instrumentCue({...reading,low:true},4),[710,.68]);
  assert.deepEqual(instrumentCue({...reading,low:true,stall:true},4),[360,.56]);
  assert.equal(instrumentCue({...reading,toneHz:0,stall:true},4),undefined);
});

test('監視艇はコース中央を横切らず、姿勢は進行方向に追従する',()=>{
  const boat=marshalLaunch();
  for (let t=0;t<120;t+=.5) {
    boat.userData.patrol(t);
    const p=boat.position.clone(), yaw=boat.rotation.y;
    assert.ok(p.x < -80);
    boat.userData.patrol(t+.01);
    const v=boat.position.clone().sub(p);
    assert.ok(v.x*Math.cos(yaw)-v.z*Math.sin(yaw)>0);
  }
});
