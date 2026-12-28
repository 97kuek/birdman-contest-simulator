const crowd = { roar:[0,2.64], clap:[2.64,2.54] };
const calls = { great:[.16,.93], excellent:[2.05,.98], unbelievable:[3.73,1.62] };

const reactions = {
  normal:   { clap:.30, delay:0,   finish:.25, rate:.96, pause:.62 },
  good:     { clap:.47, delay:0,   finish:.35, rate:1,   pause:.81 },
  personal: { clap:.59, delay:.08, finish:.43, rate:1.08,pause:1.06 },
  official: { clap:.68, delay:.32, finish:.52, rate:1.16,pause:1.32 },
};

export function isResultReveal(previous, stage, board) {
  if (stage !== 'result') return false;
  if (board.reaction === 'podium') return previous === 'landing' || previous === 'ruling';
  return board.outcome === 'trial' ? previous === 'flight' || previous === 'landing' :
    previous === 'landing' && board.outcome === 'scored';
}

export function resultSound({outcome, metres, highlight, gates, total='3'}) {
  if (gates != null) return gates === total ? (highlight==='perfect' ? reactions.official : reactions.personal) : Number(gates) === Number(total)-1 ? reactions.good : reactions.normal;
  if (highlight === 'allTime' || highlight === 'winner2026' || highlight === 'perfect') return reactions.official;
  if (highlight === 'personal') return reactions.personal;
  return outcome === 'trial' || metres >= 200 ? reactions.good : reactions.normal;
}

export function praiseFor({outcome, metres, highlight, gates, total='3'}) {
  if (outcome === 'trial') return highlight === 'perfect' ? 'unbelievable' : highlight === 'personal' ? 'excellent' : 'great';
  if (gates != null) return gates === total ? (highlight==='perfect' ? 'unbelievable' : 'excellent') : null;
  if (metres >= 400) return 'unbelievable';
  if (metres >= 300) return 'excellent';
  if (metres >= 100 && highlight === 'personal') return 'great';
  return null;
}

export function teamSound(context, load) {
  let stage, enabled, generation = 0, nextCrowd = 0;
  const playing = new Set();
  function stop(fade = .015) {
    generation++;
    nextCrowd = 0;
    for (const {source,gain} of playing) {
      gain.gain.setTargetAtTime(0, context.currentTime, fade);
      source.stop(context.currentTime + fade*5);
    }
    // Keep fading sources until onended so muting can still cut a long tail.
  }

  async function cue(name, level, delay = 0, stands = false) {
    if (!enabled) return;
    const [offset, duration] = crowd[name] ?? calls[name];
    const token = generation, when = context.currentTime + delay;
    if (crowd[name]) {
      if (when < nextCrowd) return;
      nextCrowd = when + duration;
    }
    const buffer = await load(crowd[name] ? 'cheer' : 'praise');
    if (!buffer || token !== generation || context.state !== 'running' || context.currentTime > when + .35) return;
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = buffer;
    gain.gain.value = level;
    source.connect(gain);
    let output = gain;
    if (name === 'roar') {
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = stands ? 4200 : 2600;
      output = output.connect(filter);
    }
    if (crowd[name] && context.createStereoPanner) {
      const pan = context.createStereoPanner();
      pan.pan.value = stands ? .41 : name === 'roar' ? -.32 : -.17;
      output = output.connect(pan);
    }
    output.connect(context.destination);
    const clip = { source, gain };
    playing.add(clip);
    source.onended = () => {
      playing.delete(clip);
      source.disconnect();
      output.disconnect();
    };
    source.start(when, offset, duration);
  }
  return {
    update(next, audible, board) {
      const previous = stage;
      if ((!audible && enabled) || next !== stage) {
        const reveal = audible && previous === 'landing' && next === 'result';
        // Let the far stand carry across the cut into the nearer applause.
        stop(reveal ? (resultSound(board) === reactions.official ? .34 : .105) : .015);
      }
      stage = next;
      enabled = audible;
      if (isResultReveal(previous,stage,board)) {
        if (board.reaction === 'podium') { cue('clap',.7); return .72; }
        if (board.reaction === 'lead') { cue('roar',.46); return .9; }
        if (board.reaction === 'close') return 1.12;
        if (board.reaction === 'short') return .3;
        const call = praiseFor(board), reaction = resultSound(board);
        cue('clap', reaction.clap, reaction.delay);
        const callDelay = .65 + reaction.delay;
        if (call) cue(call, board.highlight ? .52 : .45, callDelay);
        return call ? callDelay + calls[call][1] : reaction.pause;
      }
    },
    deck({success,highlight,close,official}) {
      if (stage !== 'landing' || !enabled || close || !success) return;
      if (official) cue('roar', .63, .04, true);
      else cue('roar', highlight ? .51 : .34, .12);
    },
    milestone(mark) {
      if (stage !== 'flight') return;
      if (mark === 'return') cue('clap', .34);
      if (mark === 'last') cue('roar', .36);
      if (mark === 'perfect') cue('roar', .56);
      if (mark === 'clean') cue('clap',.25);
      if (mark === '100' || mark === '200') cue('clap',mark === '100' ? .39 : .49);
      if (mark === '300' || mark === '400' || mark === 'best') cue('roar',mark === 'best' ? .56 : mark === '400' ? .43 : .33);
    },
  };
}
