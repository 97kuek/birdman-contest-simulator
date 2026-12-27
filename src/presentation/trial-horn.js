// A buoy gives one held blast on entry and two short replies on exit.
// The lower horn on the finish boat only answers a confirmed touchdown.
export function trialHorn(context, cue) {
  const { sampleRate } = context;
  const reply = cue === 'return', finish = cue === 'finish';
  const length = finish ? .77 : reply ? .17 : .45;
  const second = reply ? .31 : 0;
  const buffer = context.createBuffer(1, Math.ceil((length + second + .32) * sampleRate), sampleRate);
  const data = buffer.getChannelData(0);
  const reed = 2 * Math.PI * (finish ? 217 : reply ? 362 : 289) / sampleRate;
  for (const offset of reply ? [0, second] : [0]) {
    let phase = 0, air = 0;
    const first = Math.round(offset * sampleRate);
    for (let i = 0; i < length * sampleRate; i++) {
      const t = i / sampleRate;
      const pressure = Math.min(1, t / .028, (length - t) / .065);
      air += .27 * (Math.random() * 2 - 1 - air);
      phase += reed * (.94 + .06 * pressure - .015 * t / length + .008 * air);
      // A brief bright attack reads through the wind even on phone speakers.
      const edge = .095 * Math.exp(-18*t) * Math.sin(5*phase);
      const tube = .42 * Math.sin(phase) + .225 * Math.sin(2 * phase) + .13 * Math.sin(3 * phase) + edge;
      data[first+i] = pressure * (tube + .19 * Math.sin(1.013 * phase) + .14 * air);
    }
  }
  // Two soft returns across the lake. A single buffer keeps the reply
  // and reflections in step, and lets mute cancel the entire signal.
  const echo = Math.round(.16 * sampleRate);
  for (let i = data.length - 1; i >= echo; i--) {
    data[i] += .16 * data[i-echo];
    if (i >= 2 * echo) data[i] += .065 * data[i-2*echo];
  }
  return buffer;
}
