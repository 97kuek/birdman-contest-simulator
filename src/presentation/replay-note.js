export function pilotHint(note, mode) {
  if (mode === 'keys') return note;
  const tilt = mode === 'tilt';
  return note.replace(/[↑↓←→]を早めに離そう/, tilt ? '傾きを早めに戻そう' : '指を早めに離そう')
    .replace('↑で少し下げよう', tilt ? '少し奥に傾けよう' : '少し上にスワイプ')
    .replace('↓で機首を少し上げよう', tilt ? '少し手前に傾けよう' : '少し下にスワイプ')
    .replace('↓を短く入れて機首を少し上げよう', tilt ? '少し手前に傾けよう' : '下に短くスワイプ');
}

const one = n => n.toFixed(1);

const INPUT_WORDS = {
  keys: { pull: '↓', push: '↑' },
  touch: { pull: '下スワイプ', push: '上スワイプ' },
  tilt: { pull: '手前への傾き', push: '奥への傾き' },
};
const ACTIONS = {
  'pull-short': { keys: '↓を短く入れよう', touch: '下へ短くスワイプ', tilt: '少し手前に傾けよう' },
  'pull-earlier': { keys: '↓を少し早めに短く', touch: '少し早めに下へスワイプ', tilt: '少し早めに手前へ傾けよう' },
  'release-pull': { keys: '↓を早めに離そう', touch: '指を早めに離そう', tilt: '傾きを早めに戻そう' },
  'release-push': { keys: '↑を早めに離そう', touch: '指を早めに離そう', tilt: '傾きを早めに戻そう' },
  'push-small': { keys: '↑で少し下げよう', touch: '少し上へスワイプ', tilt: '少し奥に傾けよう' },
  rudder: { keys: '←→で早めに当て舵', touch: '左右スワイプで早めに当て舵', tilt: '左右の傾きで早めに当て舵' },
  'hold-small': { keys: '入力は小さく', touch: '入力は小さく', tilt: '入力は小さく' },
};

function momentPlace(m) {
  return m.distance >= 5 ? Math.round(m.distance) + ' m地点' : '離台 ' + one(m.t) + ' 秒';
}

// Phrases are kept whole so Japanese lines break between them.
export function momentLines(m, mode = 'keys') {
  if (m.kind === 'gate') return {chip:m.label, description:m.label, context:m.label, advice:m.advice};
  const key = INPUT_WORDS[mode] ? mode : 'keys';
  const words = INPUT_WORDS[key];
  const what = m.what.replace(/\{(pull|push)\}/g, (_, w) => words[w]);
  const height = '高さ ' + one(m.height) + ' m';
  const compare = m.compare ? one(m.compare.t) + ' 秒時点で前回より ' + one(Math.abs(m.compare.diff)) + (m.compare.diff>0?' m 低い':' m 高い') : null;
  const act = ACTIONS[m.act]?.[key];
  const next = act ? [m.tag, m.when, act].filter(Boolean) : null;
  const chip = momentPlace(m) + ' ' + m.label;
  const description = m.kind==='gap' && compare ? compare : what.replaceAll(' m/s',' m/s');
  const context = [chip, height, description].join('。');
  return { description, advice: next?.join(' '), context, aria:[context,next?.join(' ')].filter(Boolean).join('。'), chip };
}

export function replayNote(score, mode) {
  if (!score) return '';
  const { trial, skills } = score;
  const fix = !skills?.manual && trial?.fix;
  const warning = score.controlTip && (skills?.debrief?.match(/失速|早めに離そう/) ? skills.debrief : score.note);
  return pilotHint(warning || fix || skills?.debrief || score.note || score.praise || '', mode);
}
// Preserve the flight-specific advice when the scene supplies a generic tip.
// Successful manoeuvres already have a quantitative description in the scene.
export function replayFeedback(lines, note) {
  if (!lines) return { text:note ?? '', aria:'' };
  const tip = note && !note.startsWith('操作が効いた') ? note : lines.advice || note;
  const text = [lines.description,tip].filter(Boolean).join('\n');
  return { text, aria:[lines.context,tip].filter(Boolean).join('。') };
}
