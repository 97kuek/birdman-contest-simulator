const periods = [['dawn',90],['day',300],['rain',360],['sunset',470],['night',600]];
export const skies = Object.freeze(periods.map(([sky])=>sky));
export function skyAt(now = Date.now()) {
  const second = (now % 600000) / 1000;
  return periods.find(([,end]) => second < end)[0];
}
