// Round once at the same decimal boundary as the result board. Multiplying
// first can turn a sub-half-centimetre remainder into an exact tie.
export function toCm(distance) {
  if (!Number.isFinite(distance)) return NaN;
  return Number(distance.toFixed(2).replace('.', ''));
}

export function metres(cm) {
  return cm == null ? '—' : (cm / 100).toFixed(2) + ' m';
}
