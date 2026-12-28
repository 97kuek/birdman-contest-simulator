// Button roles are shared by the menu and flight mixers. A cue describes
// [sample, gain, rate, optional stereo pan]. No audio state lives here.
export const flightStart = '#launch, #retry, #relay-start button';
export const flightAudioTriggers = flightStart + ', #design-fly, [data-launch], #confirm-heading, #result-replay, #replay-play, [data-view]';

export const menuSounds = {
  start: ['launch', .48, 1],
  open: ['plip', .32, 1.18],
  back: ['plip', .32, .76],
  select: ['switch', .28, 1],
  increase: ['switch', .22, 1.22],
  decrease: ['switch', .22, .84],
  view: ['swish', .38, 1.15],
  balanced: ['confirm', .4, 1.16],
  previous: ['plip', .4, .94, -.53],
  next: ['plip', .4, 1.12, .53],
};

export function menuCue(button) {
  const { id, dataset, type, checked } = button;
  const sound = menuSounds;
  if (button.disabled || button.closest('#confirm-heading, #touch-controls, #pedal-controls, #pedal-modes, [type=range]')) return null;
  if (type === 'checkbox') return checked ? sound.open : sound.back;
  if (type === 'radio' || type === 'color' || button.tagName === 'SELECT') return sound.select;
  if (button.tagName === 'INPUT') return null;
  if (button.tagName === 'SUMMARY') return button.parentElement.open ? sound.back : sound.open;
  if (id==='design-fly' || button.matches('[data-launch]')) return null;
  if (id==='launch' && dataset.ready==='false') return sound.select;
  if (button.matches(flightStart)) return sound.start;
  if ((id==='aircraft-prev' || id==='aircraft-next') && button.getAttribute?.('aria-pressed')==='true') return null;
  switch (id) {
    case 'choose-glider': case 'choose-powered': return sound.open;
    case 'division-back': return sound.back;
    case 'aircraft-prev': return sound.previous;
    case 'aircraft-next': return sound.next;
    case 'replay-play': return dataset.state === 'pause' ? sound.back : sound.open;
    case 'zoom-in': case 'design-plus': return sound.increase;
    case 'zoom-out': case 'design-less': return sound.decrease;
    case 'camera-hud-toggle': case 'replay-analysis':
      return button.getAttribute('aria-expanded') === 'true' ? sound.back : sound.open;
    case 'replay-close': case 'return-to-setup': case 'flight-action': case 'design-close':
    case 'design-undo': case 'design-overview': return sound.back;
    case 'result-replay': case 'camera-reset': case 'chart-switch': case 'design-state': return sound.view;
    case 'sound-settings': case 'open-sources': return sound.open;
    // Feedback follows the actual adjustment or its resulting balance.
    case 'design-trim': return null;
  }
  if (button.matches('.design-handle')) return null;
  if (dataset.key || dataset.view) return sound.view;
  if (button.matches('[data-close], .dialog-top button, [popovertargetaction=hide], #leave-match button')) return sound.back;
  if (button.matches('[aria-haspopup=dialog]')) return sound.open;
  return sound.select;
}

// Shared sound bank. Pan the approach call towards the upcoming turn.
export const trialSounds = {
  ready:[['count',.32,1.24]],
  start:[['go',.46,1.22],['wind-pass',.46,1.1]],
  rest:[['switch',.31,.72]],
  empty:[['plip',.44,.58]],
  recharged:[['confirm',.3,1.35]],
  steady:[['confirm',.41,1.25]],
  sprint:[['swish',.48,1.18],['wind-pass',.34,1.28]],
  cruise:[['switch',.35,.83]],
  split:[['plip',.36,1.38]],
  prepare:[['switch',.29,.92]],
  overtake:[['wind-pass',.46,1.32],['confirm',.41,1.45]],
  attack:[['confirm',.39,1.22]],
  turn:[['wind-pass',.23,.86]],
  half:[['plip',.32,1.04]],
  level:[['switch',.36,1.14]],
  return:[['wind-pass',.29,1.15]],
  low:[['plip',.32,.68]],
  last:[['plip',.39,1.59]],
  land:[['wind-pass',.49,1.38]],
  finish:[['cheer',.58,1]],
  miss:[['near-miss',.49,.91]],
};
