export function svg(tag, props, parent) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(props)) element.setAttribute(key, value);
  parent.append(element);
  return element;
}

export function timePlot(figure, title, ticks, times, interval, { width = 520, height = 105, left = 35 } = {}) {
  const top = 10, bottom = height - 23, right = width - 12;
  const x = t => left + (right - left) * t / times.at(-1);
  const y = v => top + (bottom - top) * (ticks.at(-1) - v) / (ticks.at(-1) - ticks[0]);
  const g = svg('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': title }, figure);
  svg('rect', { x: x(interval[0]), y: top, width: x(interval[1]) - x(interval[0]), height: bottom - top, fill: '#e0ebf9' }, g);
  for (const v of ticks) {
    svg('line', { x1: left, x2: right, y1: y(v), y2: y(v), stroke: '#d5dfe6' }, g);
    svg('text', { x: left - 5, y: y(v) + 4, 'text-anchor': 'end' }, g).textContent = v;
  }
  for (const t of times)
    svg('text', { x: x(t), y: height - 5, 'text-anchor': 'middle' }, g).textContent = t + (t === times.at(-1) ? ' s' : '');
  return { g, x, y, top, bottom };
}
