// The spatial field specifies horizontal components at 10 m above local ground. Gust speed
// bounds the horizontal departure from that mean. Updraft is positive upward.
const STEADY_WIND_SPEED = 1.2;
function steadyWind(label, headwind, crosswind) {
  return Object.freeze({ label, lakeWindSpeed: STEADY_WIND_SPEED, gustSpeed: 0, headwind, crosswind });
}
// The east shore faces the lake. Components are resolved about the launch
// platform, whose bearing is 295°. A westerly is 25° left of its forward axis.
function localWeather(period, level, speed, along, lateral, vertical, cellMetres) {
  const day = period === 'day';
  const westWind = day ? speed : -speed;
  const label = (day ? '昼の湖風' : '夜の陸風') + '・' + level;
  const angle = -25 * Math.PI / 180;
  const field = Object.freeze({ head: westWind * Math.cos(angle), cross: westWind * Math.sin(angle),
    along, lateral, vertical, cellMetres });
  return Object.freeze({ label, period, field, lakeWindSpeed: Math.abs(westWind), gustSpeed: along });
}
export const WEATHER = Object.freeze({
  head: steadyWind('向かい風', STEADY_WIND_SPEED, 0),
  tail: steadyWind('追い風', -STEADY_WIND_SPEED, 0),
  cross: steadyWind('横風', 0, -STEADY_WIND_SPEED),
  'day-easy': localWeather('day', '初級', 0.70, 0.17, 0.16, 0.04, 55),
  'day-normal': localWeather('day', '中級', 1.20, 0.52, 0.65, 0.14, 36),
  'day-hard': localWeather('day', '上級', 1.65, 0.90, 1.35, 0.27, 24),
  'night-easy': localWeather('night', '初級', 0.40, 0.14, 0.15, 0.035, 55),
  'night-normal': localWeather('night', '中級', 0.70, 0.34, 0.56, 0.12, 36),
  'night-hard': localWeather('night', '上級', 0.95, 0.52, 1.20, 0.24, 24),
  reference: Object.freeze({ label: '基準風', lakeWindSpeed: STEADY_WIND_SPEED, gustSpeed: 0,
    description: 'ログに合わせた推定向かい風 0〜1.2 m/s' }),
  calm: Object.freeze({ label: '無風', lakeWindSpeed: 0, gustSpeed: 0,
    description: '仮想条件。水平風・鉛直風ともに 0 m/s' }),
  gust: Object.freeze({ label: '変動風', lakeWindSpeed: 2.2, gustSpeed: 1.15,
    description: '仮想条件。沖の平均向かい風 2.2 m/s、水平変動は最大 ±1.15 m/s、鉛直風は最大 ±0.40 m/s' }),
});
