import { isPowered } from '../domain/aircraft-kind.js';
import { SPINUP_SECONDS } from '../domain/powered-launch.js';

export const spinCue = 4.2;
export const prelaunchPedalSeconds = SPINUP_SECONDS;
export const poweredRetryStart = 5.3;
export const retryStart = 3.60;
const checks = [
  [0, '左翼、いいですか？'], [1.01, 'はい！', 'left'],
  [1.45, '右翼、いいですか？'], [2.45, 'はい！', 'right'],
  [2.90, '行きます'], [retryStart, '3'], [retryStart+1, '2'], [retryStart+2, '1'], [retryStart+3, 'GO'],
];
// Keep the powered aircraft's spin-up tied to its existing physical timeline.
const powered = [
  [0,'左翼、いいですか？'], [1.25,'はい！','left'], [2.1,'右翼、いいですか？'],
  [3.35,'はい！','right'], [spinCue,'ペラ回します！'], [poweredRetryStart,'3'], [6.3,'2'], [7.3,'1'], [8.3,'GO'],
];
export function launchCue(seconds, aircraftId = 'ryukai') {
  const cues = isPowered(aircraftId) ? powered : checks;
  const [at, label, wing = ''] = cues.findLast(([at]) => at <= seconds);
  const call = aircraftId === 'qx25' ? label.replace('左翼', '左').replace('右翼', '右') : label;
  return { label: call, wing, go: label === 'GO', elapsed: seconds - at, spinSeconds: Math.max(0, seconds - spinCue) };
}

export function wingShot(seconds, aircraftId = 'ryukai') {
  const cues = isPowered(aircraftId) ? powered : checks;
  const switchAt = cues[2][0];
  if (seconds >= cues[4][0]) return null;
  const cue = launchCue(seconds, aircraftId);
  const left = seconds < switchAt;
  return {wing:left ? 'left' : 'right', seconds:left ? seconds : seconds - switchAt, answer:cue.wing ? cue.elapsed : -1};
}
