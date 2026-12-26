import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { FloatType } from 'three';
import { mobileEnvironment } from '../analysis/mobile-environment.js';

test('スマホ用の環境マップは各象限の光量を維持して容量を1割未満に抑える',()=>{
  const original=readFileSync('src/rendering/workshop/foundry.hdr');
  const small=mobileEnvironment(original);
  assert.ok(small.length<original.length*.1);
  function light(bytes) {
    const {data,width,height}=new HDRLoader().setDataType(FloatType).parse(
      bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    const result=Array(4).fill(0);
    for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
      const i=(y*width+x)*4;
      result[2*(y>=height/2)+(x>=width/2)]+=(data[i]+data[i+1]+data[i+2])/(width*height);
    }
    return result;
  }
  const before=light(original);
  light(small).forEach((value,i)=>assert.ok(Math.abs(value/before[i]-1)<.01));
});
