// node analysis/ren-vibration.js [trace|matrix|sweep] [speed_mps] [GJ_Nm2] [offset] [cg] [radius] [damping]
import { gustTrial, vibrationModel } from '../src/domain/ren-vibration.js';
import { torsionResponse } from '../src/domain/ren-torsion.js';
import { RADIANS_PER_DEGREE } from '../src/domain/units.js';

const [speed = 7.2, rigidity = 2000, offset = .1, cg = .4, radius = .25, damping = .03] = process.argv.slice(3).map(Number);
const params = { speed, rigidity, offset, cg, radius, damping };
function stateMatrix(params) {
  const { size, derivative } = vibrationModel(params);
  const x = new Float64Array(size), rate = x.slice();
  // The model is linear. Apply each unit vector, no finite difference needed.
  const columns = Array.from(x, (_, i) => {
    x[i] = 1;
    derivative(x, rate);
    x[i] = 0;
    return rate.slice();
  });
  return columns;
}

if (process.argv[2] === 'matrix') {
  const columns = stateMatrix(params);
  for (let i = 0; i < columns.length; i++) console.log(columns.map(column => column[i]).join(','));
} else if (process.argv[2] === 'sweep') {
  for (const variant of [{}, { rigidity: 4000 }, { offset: 0 },
    { cg: .45, radius: .2, damping: .01 }, { cg: .35, radius: .3, damping: .05 }]) {
    for (let i = 30; i <= 160; i++) {
      const p = { ...params, ...variant, speed: i / 10 };
      const columns = stateMatrix(p);
      console.log([p.speed, p.rigidity, p.offset, p.cg, p.radius, p.damping,
        torsionResponse(p).ratio, ...columns.flatMap(col => [...col])].join(','));
    }
  }
} else {
  const { samples, truncated } = gustTrial(params);
  console.log('time_s,left_bend_mm,right_bend_mm,left_twist_deg,right_twist_deg');
  for (const { t, leftBend, rightBend, leftTwist, rightTwist } of samples)
    console.log([t, leftBend * 1000, rightBend * 1000, leftTwist / RADIANS_PER_DEGREE, rightTwist / RADIANS_PER_DEGREE].join(','));
  if (truncated) console.error('微小変形の範囲を超えたため試験を中断しました。');
}
