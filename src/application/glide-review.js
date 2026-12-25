// Retain four positions per second and the contact point. The full replay,
// pilot inputs and design stay in the session, never in the public ranking.
export function glideTrace(run) {
  const points = [];
  let next = 0;
  for (const s of run.samples) {
    if (s.t + 1e-6 < next && s !== run.samples.at(-1)) continue;
    points.push([s.t, s.height, s.speed].map(n => Math.round(n * 100) / 100));
    next += .25;
  }
  return { cm: Math.round(Number(run.distance.toFixed(2))*100), points };
}

export function readTrace(raw, cm) {
  if (!raw || raw.length > 24000 || cm == null) return null;
  let data;
  try { data = JSON.parse(raw); } catch { return null; }
  const pts = data?.points;
  if (data?.cm !== cm || !Array.isArray(pts) || pts.length < 2 || pts.length > 482 ||
      !pts.every((p,i) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
        && p[0] >= 0 && p[0] <= 120 && (i ? p[0] >= pts[i-1][0] : p[0] === 0)
        && Math.abs(p[1]) < 200 && p[2] >= 0 && p[2] < 150)) return null;
  return data;
}

// Compare at the same time after release. A larger height alone cannot
// demonstrate a better glide because the aircraft may also have slowed down.
export function glideNote(run, current, previous) {
  if (Number.isFinite(run.stallAt)) return '離台' + run.stallAt.toFixed(1) + '秒で失速域へ　次は迎角を抑えよう';
  const last = current.points.at(-1);
  if (run.pitchAtTwoSeconds < -10 && last[0] < 8) {
    return '離台2秒後に機首下げ ' + Math.abs(run.pitchAtTwoSeconds).toFixed(1) + '°　次は少し引こう';
  }
  if (previous) {
    for (const t of [10, 5, 2]) {
      const point = current.points[t*4], prior = previous.points[t*4];
      if (point?.[0] !== t || prior?.[0] !== t) continue;
      const height = point[1] - prior[1], speed = point[2] - prior[2];
      if (Math.abs(height) >= .15 || Math.abs(speed) >= .15) {
        const signed = n => Math.abs(n) < .05 ? '±0.0' : (n > 0 ? '+' : '−') + Math.abs(n).toFixed(1);
        return t + '秒後の前回比　高度 ' + signed(height) + ' m　対気 ' + signed(speed) + ' m/s';
      }
    }
    const duration = last[0] - previous.points.at(-1)[0];
    if (Math.abs(duration) >= .1) return '飛行時間　前回より ' + Math.abs(duration).toFixed(1) + ' 秒' + (duration > 0 ? '長い' : '短い');
  }
  if (last[0] <= 5) return '離台後 ' + last[0].toFixed(1) + ' 秒で着水';
  const low = current.points.slice(0,21).reduce((a,b) => a[1] < b[1] ? a : b);
  return '序盤の最低高度 ' + low[1].toFixed(1) + ' m（離台 ' + low[0].toFixed(1) + ' 秒後）';
}
