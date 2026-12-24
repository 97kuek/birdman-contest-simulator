// Avoid narrating routine attitude corrections. Warn first and only call
// a distance at the crossing, never after a warning has passed.
export function createRaceCommentary() {
  let lastHundred = 0, lastUnsafe = -Infinity, warned = false;
  return {
    airborne({ t, distance }, shoreAhead = false) {
      const hundred = Math.floor(distance / 100);
      const crossed = hundred > lastHundred;
      lastHundred = Math.max(lastHundred, hundred);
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
      } else if (crossed && t - lastUnsafe > 4) {
        return hundred * 100 + ' m 通過';
      }
    },
  };
}
