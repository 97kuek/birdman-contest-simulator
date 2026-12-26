// Don't queue celebrations behind a hazard. Crossings can occur again as
// a glider turns back, but each is announced only once in a flight.
export function createRaceCommentary(best = null, signal = () => {}, match = false) {
  let lastHundred = 0, lastUnsafe = -Infinity, warned = false, near = false, passed = false;
  return {
    airborne({ t, distance }, shoreAhead = false) {
      const hundred = Math.floor(distance / 100);
      const crossed = hundred > lastHundred;
      lastHundred = Math.max(lastHundred, hundred);
      const update = best > 0 && !passed && Number(distance.toFixed(2)) > best;
      const close = best >= 50 && !near && !passed && distance < best && distance >= best - 25;
      near ||= close;
      passed ||= update;
      if (shoreAhead) {
        lastUnsafe = t;
        if (!warned) {
          warned = true;
          return '岸が近づいています。湖側へ旋回してください';
        }
      } else if (warned) {
        if (t - lastUnsafe < 1) return;
        warned = false;
        return '進路が湖側に戻りました';
      } else if (t - lastUnsafe > 4) {
        if (update) {
          signal('best');
          return match ? 'トップに出ました！' : '自己ベスト地点を通過！';
        }
        if (crossed) {
          if (hundred <= 4) signal(String(hundred*100));
          return hundred * 100 + ' m 通過';
        }
        if (close) {
          signal('near');
          return match ? 'トップまであとわずか！' : '自己ベストまで あと ' + Math.ceil(best - distance) + ' m';
        }
      }
    },
  };
}
