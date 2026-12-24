export function setupCaptions() {
  const panel = document.getElementById('commentary');
  const text = document.getElementById('commentary-text');
  const dialog = document.getElementById('source-dialog');
  let timer;
  function clear() {
    clearTimeout(timer);
    panel.hidden = true;
  }
  function show(line, duration = 3000, speaker = '') {
    clear();
    if (document.hidden || dialog.open) return;
    text.textContent = speaker ? speaker + '　' + line : line;
    panel.hidden = false;
    timer = setTimeout(clear, duration);
  }
  return { show, clear };
}
