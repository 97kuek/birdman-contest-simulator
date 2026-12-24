// Forward, right, centre height and clear radius, in metres in the launch frame.
// A shorter radius on the low approach calls for a controlled descent.
function route(id, name, hint, points) {
  const gates = points.map(([forward, right, height = 9, radius = 8.5]) =>
    Object.freeze({ right, forward, height, radius }));
  return Object.freeze({ id, name, hint, gates: Object.freeze(gates), length: gates.at(-1).forward });
}
// Separate course records whenever distances or gate geometry change.
export const courseVersion = 'v2';
export const courses = Object.freeze([
  route(1, '松原の風', '輪の中に機体の中心を通そう', [
    [90,0,9.5,11], [210,8,9,11], [335,12,9,11],
  ]),
  route(2, '沖への弧', '右にゆっくり旋回し、最後は水平に', [
    [90,0], [215,4], [335,15], [455,30], [575,39],
  ]),
  route(3, '水面すれすれ', '少しずつ高度を下げ、低い輪をくぐろう', [
    [90,0], [215,3,8.5,8], [335,5,7,6.5], [455,4,5.8,5.3],
    [575,0,4.6,4], [695,-4,5.4,4.8], [815,-6,6.6,6],
  ]),
  route(4, '湖上のつづら折り', '次の輪を見ながら、早めに切り返そう', [
    [90,0], [205,-4], [320,-12], [435,-16,8,7.5], [550,-10,8,7.5],
    [665,4], [780,17], [895,19,8,7.5], [1010,8,8,7],
  ]),
  route(5, '琵琶湖千景', '旋回と低空飛行をつないで、沖の1.2 kmへ', [
    [90,0], [195,6], [300,19,8,7.5], [405,29,8,7], [510,30,7,6.5],
    [615,22,6,5.5], [720,6,5.5,5], [825,-10,6,5.5], [930,-20,7,6],
    [1035,-18,8,7], [1140,-9,8,7], [1245,0,7,6],
  ]),
]);

export function courseById(id = 1) {
  return courses[id - 1];
}
