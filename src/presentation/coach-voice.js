// One mono recording, one phrase per 1.5 s slot. The slight stereo bias
// follows the requested input, never the pole or the position of the boat.
export const spinUp = [0,.96,1,0];
const clips = {
  right:[1.5,.40,1,.32], left:[3,.46,1,-.32],
  release:[4.5,.82,1.04,0], level:[6,1.45,1.1,0],
  last:[7.5,1.05,1,0], raise:[9,.98,1.04,0],
  attack:[10.5,1.17,1.02,0], land:[12,1.06,1,0], return:[13.5,1.38,1.04,0],
};

export function coachVoice() {
  let previous, next = 0, repeat = 0;
  return (event, now) => {
    if (!event.title) return;
    const {cue, aim, direction} = event;
    const name = aim === 0 ? 'level' : direction ? (direction > 0 ? 'right' : 'left') :
      event.voice ?? (cue === 'level' ? null : cue);
    const clip = clips[name];
    if (!clip || (name === previous && now < repeat)) return;
    // A safety correction or a release must interrupt encouragement.
    if (now < next && !direction && !['raise','release','land'].includes(name)) return;
    previous = name;
    next = now + clip[1]/clip[2] + .65;
    repeat = now + (direction ? 2.4 : 4);
    return clip;
  };
}
