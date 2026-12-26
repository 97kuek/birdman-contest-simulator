export function setupCaptions() {
  const panel = document.getElementById('commentary');
  const text = document.getElementById('commentary-text');
  const dialog = document.getElementById('source-dialog');
  let timer;
  function clear() {
    clearTimeout(timer);
    panel.hidden = true;
  }
  function show(line, duration = 3000, speaker = '', skill = '') {
    clear();
    if (document.hidden || dialog.open) return;
    text.toggleAttribute?.('data-skill',Boolean(skill));
    if (skill) text.setAttribute?.('data-skill',skill);
    text.toggleAttribute?.('data-warning', /岸|禁止|接触|折れ/.test(line));
    const mark = !speaker && /^(\d+) m 通過$/.exec(line);
    text.toggleAttribute?.('data-distance', Boolean(mark));
    if (mark) {
      const number = document.createElement('b');
      const unit = document.createElement('span');
      number.textContent = mark[1];
      unit.textContent = 'm';
      text.replaceChildren(number, ' ', unit, ' 通過');
    } else text.textContent = speaker ? speaker + '　' + line : line;
    panel.hidden = false;
    timer = setTimeout(clear, duration);
  }
  return { show, clear };
}
