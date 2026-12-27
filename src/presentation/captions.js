export function setupCaptions() {
  const panel = document.getElementById('commentary');
  const text = document.getElementById('commentary-text');
  const detail = document.getElementById('commentary-detail');
  const dialog = document.getElementById('source-dialog');
  let timer, skillId, priority=0;
  // Only a single message owns the flight caption. Keep safety and control
  // prompts visible; never queue expired praise behind an urgent call.
  const warning = /岸|禁止|接触|折れ/;
  function clear() {
    priority=0;
    skillId = undefined;
    clearTimeout(timer);
    panel.hidden = true;
  }
  function show(line, duration = 3000, speaker = '', skill = '', subtitle = '') {
    if (document.hidden || dialog.open) return clear();
    const rank=warning.test(line) ? 5 : skill==='guide' ? 4 : skill==='best' ? 3 : !skill || skill==='near' ? 2 : 1;
    if (rank<priority && !line.includes('進路が湖側に戻り')) return false;
    clear();
    priority=rank;
    skillId = skill;
    text.toggleAttribute?.('data-skill',Boolean(skill));
    if (skill) text.setAttribute?.('data-skill',skill);
    text.toggleAttribute?.('data-warning', warning.test(line));
    const mark = !speaker && /^(?:(\d+) m 通過|残り (\d+) m)$/.exec(line);
    text.toggleAttribute?.('data-distance', Boolean(mark));
    if (mark) {
      const number = document.createElement('b');
      const unit = document.createElement('span');
      number.textContent = mark[1] ?? mark[2];
      unit.textContent = 'm';
      if (mark[1]) text.replaceChildren(number, ' ', unit, ' 通過');
      else text.replaceChildren('残り ', number, ' ', unit);
    } else text.textContent = speaker ? speaker + '　' + line : line;
    if (detail) {
      detail.textContent=subtitle;
      detail.hidden=!subtitle;
    }
    panel.hidden = false;
    timer = setTimeout(clear, duration);
    return true;
  }
  function clearPraise() {
    if (skillId && ['guide','clean','steady','crosswind','stretch','skim'].includes(skillId)) clear();
  }
  return { show, clear, clearPraise };
}
