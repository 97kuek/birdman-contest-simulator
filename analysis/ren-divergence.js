// Compare the uniform-slope half wing with the coupled, two-mode wings.
// Usage: node analysis/ren-divergence.js [GJ_Nm2] [EA_minus_AC_fraction] [speed_mps]
import { pathToFileURL } from 'node:url';
import { AIR_DENSITY, CRUISE_AIRCRAFT } from '../src/domain/powered-cruise.js';
import { torsionResponse } from '../src/domain/ren-torsion.js';
import { criticalPressure } from '../src/domain/ren-divergence.js';

const plane = CRUISE_AIRCRAFT.ren;
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [rigidity = 2000, offset = .10, speed = plane.speed] = process.argv.slice(2).map(Number);
  if (!Number.isFinite(speed) || speed < 0) throw new RangeError('Invalid airspeed');
  const qD = criticalPressure({ rigidity, offset });
  const q = .5 * AIR_DENSITY * speed ** 2;
  console.log('仮定 GJ %s N·m²、弾性軸−空力中心 %s 翼弦、対気速度 %s m/s', rigidity, offset, speed);
  console.log('一様揚力傾斜の比較モデル　臨界動圧 %s Pa、発散速度 %s m/s、動圧比 q/qD %s', qD.toFixed(2),
    Math.sqrt(2 * qD / AIR_DENSITY).toFixed(2), (q / qD).toFixed(3));
  console.log(q >= qD ? '一次ねじりモードの静的安定限界を超過' :
    offset <= 0 ? 'この線形モデルでは正の発散動圧なし' : '一次ねじりモードは静的に安定');
  if (speed > 0) {
    const result = torsionResponse({ rigidity, offset, speed });
    console.log('左右翼の連成モデル　同方向 q/qD %s、逆方向 q/qD %s', result.symmetric.toFixed(4), result.antisymmetric.toFixed(4));
    if (result.ratio >= 1) console.log('静的発散域');
    else if (result.leftTip === undefined) console.log('非線形応答が収束しませんでした');
    else console.log('左翼迎角 +0.1° の応答　左翼端 %s°、右翼端 %s°、左右揚力差 %s → %s N',
      (result.leftTip * 180 / Math.PI).toFixed(4), (result.rightTip * 180 / Math.PI).toFixed(4),
      result.rigidLiftDifference.toFixed(3), result.liftDifference.toFixed(3));
  }
}
