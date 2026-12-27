import { stamina, trialPace, sprintBudget } from '../domain/ren-practice.js';
import { propTurnsPerCrank } from '../domain/ren-drive.js';

const tau = Math.PI * 2;

// One crank turn per second at native rate. Both aircraft have the same
// transmission. Their timbres are game cues, not measured spectra.
export function createPedalSound(context, destination) {
  const { sampleRate } = context;
  function voice(render, rms) {
    const buffer = context.createBuffer(1, sampleRate * 2, sampleRate);
    const data = buffer.getChannelData(0);
    let energy = 0;
    for (let i = 0; i < data.length; i++) {
      data[i] = render(i / sampleRate);
      energy += data[i] ** 2;
    }
    const scale = rms / Math.sqrt(energy / data.length);
    for (let i = 0; i < data.length; i++) data[i] *= scale;
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.value = 0;
    source.connect(gain).connect(destination);
    source.start();
    return (rate, level) => {
      const now = context.currentTime;
      source.playbackRate.setTargetAtTime(Math.max(.02, rate), now, .055);
      gain.gain.setTargetAtTime(level, now, level ? .045 : .018);
    };
  }

  function noise(cutoff) {
    const amount = -Math.expm1(-tau * cutoff / sampleRate);
    let air = 0;
    return () => air += amount * (2 * Math.random() - 1 - air);
  }
  function blade(sharp) {
    const air = noise(sharp ? 1210 : 245);
    return voice(t => {
      const phase = tau * t * propTurnsPerCrank * 2;
      const passage = (.5 + .5 * Math.cos(phase)) ** (sharp ? 7 : 2);
      return air() * (.16 + passage);
    }, .084);
  }
  function rollers(sharp) {
    const contact = noise(sharp ? 1850 : 530);
    return voice(t => {
      const tooth = (t * 44) % 1;
      const stroke = .62 - .38 * Math.cos(2 * tau * t);
      // Shorter, brighter impacts under tension, with the same roller count.
      const ring = Math.sin(tau * tooth * (sharp ? 17 : 8));
      return stroke * Math.exp((sharp ? -9 : -5) * tooth) * (.18 * ring + contact());
    }, .041);
  }
  const wash = blade(false), chain = rollers(false);
  const pressure = noise(960);
  const breathing = voice(t => pressure() * Math.sin(Math.PI*t) ** 2 * (t < 1 ? .55 : 1), .069);
  const tips = blade(true), tension = rollers(true);

  return function update(rpm, watts, distance, cadence = rpm / propTurnsPerCrank, reserve = sprintBudget, aircraftId = 'ren') {
    const { cruise, sprint } = trialPace(aircraftId);
    const range = 1 / (1 + distance / 6);
    const fatigue = Math.max(0, 1 - stamina(reserve) / .3);
    breathing(.95 + .46 * fatigue, rpm > 0 ? .095 * fatigue * range * range : 0);

    // Equal-power crossfade. Nagoya has a short, sharp stroke, Ren a
    // broader blade wash. Faster pedalling changes the pulse, not the gain.
    const load = Math.min(1, Math.max(0, watts) / cruise);
    const push = Math.min(1, Math.max(0, watts - cruise) / (sprint - cruise));
    const bright = (aircraftId === 'nagoya' ? .46 : .04) * load + .49 * push;
    const soft = Math.sqrt(1 - bright), hard = Math.sqrt(bright);
    const drive = cadence > 0 ? .085 * range * load : 0;
    chain(cadence / 60, drive * soft);
    tension(cadence / 60, drive * hard);

    // The freewheel lets the propeller coast after the rider stops.
    const rate = Math.max(0, rpm) / (60 * propTurnsPerCrank);
    const air = Math.min(1, rate ** 1.5) * (.046 + .039 * load) * range;
    wash(rate, air * soft);
    tips(rate, air * hard);
  };
}
