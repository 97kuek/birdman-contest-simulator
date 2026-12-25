// Two compressed reels. Slice at quiet gaps to keep downloads and decoder
// startup costs low. Each entry is [buffer, offset, duration] in seconds.
const takes = {
  slow: ['team', .30, 1.40], step: ['team', 2.44, 1.46],
  trust: ['team', 4.73, 1.02], ready: ['team', 6.62, .98],
  go: ['team', 8.31, 1.74], farther: ['team', 10.84, 1.49],
  steady: ['team', 13.02, 1.52], yes: ['team', 15.14, 1.54],
  roar: ['cheer', 0, 2.64], clap: ['cheer', 2.64, 2.54],
};

export function teamSound(context, load) {
  let stage, enabled, generation = 0, attempt = 0, carry = 0;
  let nextVoice = 0, nextCrowd = 0;
  const playing = new Set();

  function stop() {
    generation++;
    nextVoice = nextCrowd = 0;
    for (const {source, gain} of playing) {
      gain.gain.setTargetAtTime(0, context.currentTime, .015);
      source.stop(context.currentTime + .07);
    }
    playing.clear();
  }

  async function cue(name, level, side, delay = 0, distant = false) {
    if (!enabled) return;
    const [track, offset, duration] = takes[name];
    const now = context.currentTime, token = generation;
    const when = now + delay;
    // Closely spaced milestones share one call. The crowd can still answer it.
    if (track === 'team') {
      if (when < nextVoice) return;
      nextVoice = when + duration + .55;
    } else {
      if (when < nextCrowd) return;
      nextCrowd = when + duration;
    }
    const buffer = await load(track);
    if (!buffer || token !== generation || context.state !== 'running' || context.currentTime > when + .35) return;
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = buffer;
    gain.gain.value = level;
    source.connect(gain);
    let output = gain;
    if (distant) {
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2600;
      output = output.connect(filter);
    }
    if (context.createStereoPanner) {
      const pan = context.createStereoPanner();
      pan.pan.value = side;
      output = output.connect(pan);
    }
    output.connect(context.destination);
    const clip = { source, gain };
    playing.add(clip);
    source.onended = () => { playing.delete(clip); source.disconnect(); output.disconnect(); };
    source.start(when, offset, duration);
  }

  return {
    update(next, audible, board) {
      const previous = stage;
      // A short call at alignment can finish during the one-second lead-in.
      if ((!audible && enabled) || (next !== stage && !(stage === 'align' && next === 'countdown'))) stop();
      stage = next;
      enabled = audible;
      if (!enabled || previous === stage) return;
      if (stage === 'transfer') {
        const left = carry++ % 2 === 0;
        cue(left ? 'step' : 'slow', .48, left ? -.42 : .39, .68);
      } else if (stage === 'align') {
        ++attempt;
        if (attempt % 3) cue(attempt % 2 ? 'trust' : 'ready', .43, .36);
      } else if (stage === 'result' && previous === 'landing' && board.outcome === 'scored') {
        cue('clap', board.highlight ? .86 : .5, -.17, .21);
        if (board.highlight) cue('yes', .35, .38, .39);
      }
    },
    departure() {
      if (stage !== 'flight') return;
      // Trigger is 1.3 s before leaving the platform, as the helpers run.
      if (attempt % 2) cue('go', .44, -.34, .33);
      else cue('roar', .45, -.21, .62);
    },
    milestone(mark) {
      if (stage !== 'flight') return;
      if (mark === 'near') cue('farther', .26, -.42, 0, true);
      if (mark === '300') cue('steady', .24, .46, 0, true);
      if (mark === '400' || mark === 'best') cue('roar', mark === 'best' ? .56 : .43, -.32, 0, true);
    },
  };
}
