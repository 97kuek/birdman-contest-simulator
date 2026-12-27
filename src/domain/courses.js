import { trialById } from './time-trial.js';

// Forward, right, centre height and clear radius in metres from the ramp.
function route(id, name, hint, points) {
  const gates = points.map(([forward, right, height = 9, radius = 9]) =>
    Object.freeze({ right, forward, height, radius }));
  return Object.freeze({ id, name, hint, gates: Object.freeze(gates), length: gates.at(-1).forward,
    required: Math.ceil(gates.length * .6) });
}

export const courseVersion = 'v3';
export const courses = Object.freeze([
  route(1, '松原の風', '左へ切り返し、最後は右へ', [
    [78,5,9.5,11], [146,-4,9,11], [212,-9,9,11], [280,3,9,11], [348,15,9,11],
  ]),
  route(2, '沖への弧', '大きく右へ回り、左に戻す', [
    [82,5], [150,18], [222,38], [296,54], [372,58], [448,46], [524,21], [600,1],
  ]),
  route(3, '水面すれすれ', '降下の前に減速し、上りでスパート', [
    [80,3], [160,9,8,7.5], [240,12,6,5.6], [320,6,4.8,4.2], [400,-7,5,4.4],
    [480,-12,7,6], [560,-5,9,7], [640,9,7,6], [720,17,5,4.5], [800,13,7,6],
  ]),
  route(4, '湖上のつづら折り', '次の輪を見ながら、早めに切り返そう', [
    [80,-3], [155,-17], [230,-25], [305,-16], [380,6], [455,25], [530,27,8,7],
    [605,12,8,7], [680,-13,7,6], [755,-29,7,6], [830,-25,8,7], [905,-4], [980,15], [1055,21],
  ]),
  route(5, '琵琶湖縦走', '風と高度を読み、沖の2 kmを目指す', [
    [85,5], [170,18], [255,41], [340,58,8,7], [425,57,7,6], [510,38,6,5],
    [595,8,5.5,5], [680,-22,6,5.5], [765,-38,7,6], [850,-34,8,7], [935,-13,9,8],
    [1020,6], [1105,10], [1190,-4], [1275,-22,7,6], [1360,-26,5.5,5],
    [1445,-12,5,4.5], [1530,12,6,5], [1615,29,8,7], [1700,29,9,8], [1785,12],
    [1870,-6], [1955,-10], [2040,0,8,7],
  ]),
]);

export function courseById(id = 1) {
  return trialById(id) ?? courses[id - 1];
}
