// Round once at the same decimal boundary as the result board. Multiplying
// first can turn a sub-half-centimetre remainder into an exact tie.
export function toCm(distance) {
  if (!Number.isFinite(distance)) return NaN;
  return Number(distance.toFixed(2).replace('.', ''));
}

export function metres(cm) {
  return cm == null ? '—' : (cm / 100).toFixed(2) + ' m';
}

export const centiseconds = seconds => Math.round(seconds*100);

// A difference of two displayed times can differ from the rounded delta.
// Use one comparison for the splash, stamp, podium and commentator.
export function trialResult({seconds,delta,rival,rounding,sprintFinish}) {
  const time = centiseconds(seconds);
  const change = delta == null ? null : time-centiseconds(seconds-delta);
  const gap = rival ? time-centiseconds(rival.score) : null;
  const improved = change < 0;
  const perfect = improved && rounding<=35 && Boolean(sprintFinish);
  return {time,change,gap,improved,perfect,close:gap>0 && !improved};
}
