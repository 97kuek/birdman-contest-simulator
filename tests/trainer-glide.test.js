import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aircraftProfile} from '../src/domain/aircraft-profiles.js';
import {trainerTailTrim} from '../src/domain/trainer-trim.js';
import {freeGlide} from '../analysis/trainer-free-glide.js';

function trimmed(designSpeed) {
  const {incidence}=trainerTailTrim(aircraftProfile('custom'),designSpeed);
  assert.ok(Number.isFinite(incidence));
  return aircraftProfile('custom',{designSpeed,tailIncidence:incidence});
}

test('自由空間での定常滑空は設計画面と整合し、初速のずれも操縦なしに減衰する',()=>{
  for(const speed of [8.5,9.1,10.5,12,16]) {
    const p=trimmed(speed);
    for(const offset of [0,-.5,.5]) {
      const run=freeGlide(p,offset);
      assert.equal(run.stallAt,undefined);
      assert.ok(run.late<.03 && run.lateQ<.03 && run.lateSink<.01);
      if(offset) assert.ok(run.settling>0 && run.settling<30);
      else {
        // Check exact trim separately from the residual of the 0.01° slider.
        assert.ok(freeGlide(p,0,30,false).peak<.0001);
        assert.ok(run.peak<.0025*speed);
      }
    }
  }
});

test('標準機の失速限界付近では静的なトリムだけで外乱後の復元を保証できない',()=>{
  const p=trimmed(8.2);
  assert.equal(freeGlide(p,0,10).stallAt,undefined);
  for(const offset of [-.5,.5]) assert.ok(freeGlide(p,offset,10).stallAt<3);
});
