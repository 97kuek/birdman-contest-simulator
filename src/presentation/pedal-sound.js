import { stamina, paceWatts, sprintBudget } from '../domain/ren-practice.js';
import { propTurnsPerCrank } from '../domain/ren-drive.js';

// Both loops represent one crank revolution per second at their native rate.
// The propeller keeps its own RPM even when the freewheel disengages the crank.
export function createPedalSound(context, destination) {
  const sampleRate = context.sampleRate;
  function voice(render) {
    const buffer = context.createBuffer(1, sampleRate * 2, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = render(i / sampleRate);
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.value = 0;
    source.connect(gain).connect(destination);
    source.start();
    return { source, gain };
  }

  let air = 0, chainNoise = 0;
  const propeller = voice(t => {
    const bladePhase = 2 * Math.PI * t * propTurnsPerCrank * 2;
    const passage = (.5 + .5 * Math.cos(bladePhase)) ** 3;
    air += .047 * (2 * Math.random() - 1 - air);
    return air * (.40 + 1.7 * passage) + .024 * passage * Math.sin(6 * bladePhase);
  });
  const chain = voice(t => {
    // A short metallic contact at each roller, accented with alternating strokes.
    const tooth = (t * 44) % 1;
    const stroke = (.63+.37*Math.cos(4*Math.PI*t))*(.89+.11*Math.sin(Math.PI*t));
    const noise = Math.random() * 2 - 1;
    chainNoise += .055 * (noise - chainNoise);
    const click = Math.exp(-5 * tooth) * (.16 * Math.sin(2 * Math.PI * 8 * tooth) + .36 * chainNoise);
    return click * stroke;
  });
  // Two filtered bursts per breath. This bus is silent away from the pilot.
  let pressure=0;
  const breathing=voice(t=>{
    const envelope=Math.sin(Math.PI*t)**2;
    pressure+=.13*(Math.random()*2-1-pressure);
    return pressure*envelope*(t<1?.55:1);
  });
  function set(voice, rate, volume) {
    const now = context.currentTime;
    voice.source.playbackRate.setTargetAtTime(Math.max(.02, rate), now, .055);
    voice.gain.gain.setTargetAtTime(volume, now, .045);
  }
  return function update(rpm, watts, distance, cadence = rpm / propTurnsPerCrank, reserve=sprintBudget) {
    const rate = Math.max(0, rpm) / (60 * propTurnsPerCrank);
    const range = 1 / (1 + distance / 6);
    const strength = Math.sqrt(Math.max(0, watts) / paceWatts.cruise);
    const fatigue=Math.max(0,1-stamina(reserve)/.3);
    set(breathing,.95+.46*fatigue, rpm>0 ? .095*fatigue*range*range : 0);
    // Chain comes forward on the power stroke. Let the air take over on
    // long cruise legs, even at the same pedal cadence.
    const surge=Math.max(0,Math.min(1,(watts-paceWatts.cruise)/170));
    const drift=1+.068*Math.sin(context.currentTime*1.63)+.044*Math.sin(context.currentTime*2.11);
    set(propeller, rate, Math.min(1.5, rate ** 1.5) * (.037+.022*strength) * range * drift);
    set(chain, cadence / 60, cadence > 0 ? (.074+.042*surge) * Math.min(1.35,strength) * range * drift : 0);
  };
}
