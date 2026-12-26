import { soundBank, themeTrack } from './sound-assets.js';

export function sceneTrack(stage, editing) {
  if (stage === 'setup' && editing) return 'wii-curling';
  if (stage === 'result') return 'wii-volleyball';
  if (stage === 'replay') return 'wii-snorkeling';
  if (['setup','transfer','align','countdown','flight'].includes(stage)) return themeTrack.name;
  return null;
}

// Keep the launch theme warm for retries. Only the current extra scene
// holds decoded PCM. A late download cannot take over a subsequent scene.
export function sceneMusic(context, output, loadMain, request) {
  let source, selected, controller, generation = 0;
  function fade() {
    if (!source) return;
    const {node, mix} = source, now = context.currentTime;
    mix.gain.setTargetAtTime(0, now, .074);
    node.stop(now + .4);
    source = null;
  }
  return async name => {
    if (selected === name) return;
    selected = name;
    const ticket = ++generation;
    controller?.abort();
    controller = null;
    if (!name) return fade();
    const main = name === themeTrack.name;
    if (!main) controller = new AbortController();
    const {signal} = controller ?? {};
    const load = main ? loadMain : soundBank(context, null, url => (request ?? fetch)(url,{signal}));
    const track = await load(name);
    if (ticket !== generation) return;
    const buffer = track ?? (!main && await loadMain(themeTrack.name));
    if (ticket !== generation) return;
    if (!buffer) { selected = undefined; return fade(); }
    if (source?.node.buffer === buffer) return;
    fade();
    const node = context.createBufferSource(), mix = context.createGain();
    node.buffer = buffer;
    node.loop = true;
    node.loopStart = main || !track ? themeTrack.loopStart : 0;
    mix.gain.value = 0;
    mix.gain.setTargetAtTime(1, context.currentTime, .09);
    node.connect(mix);
    mix.connect(output);
    node.onended = () => { node.disconnect(); mix.disconnect(); };
    node.start();
    source = {node, mix};
  };
}
