import assert from 'node:assert/strict';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { trainerTailTrim } from '../src/domain/trainer-trim.js';
import { linearize } from './trainer-pitch-response.js';

console.log('speed,gain,torqueSlope,row,col,value');
for(const speed of [8.2,8.3,9.1,10.5,12]) {
  const {incidence}=trainerTailTrim(aircraftProfile('custom'),speed);
  const p=aircraftProfile('custom',{designSpeed:speed,tailIncidence:incidence});
  for (const gain of [0,.5,1,1.5,2]) {
    const {columns,torqueSlope,residual}=linearize(p,{gain});
    const alt=linearize(p,{gain,epsilon:5e-6});
    assert.ok(residual<1e-4);
    columns.forEach((column,j)=>column.forEach((v,i)=>{
      assert.ok(Math.abs(alt.columns[j][i]-v)<1e-5);
      console.log([speed,gain,torqueSlope,i,j,v].join(','));
    }));
  }
}
