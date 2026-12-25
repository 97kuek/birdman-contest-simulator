import { courses } from '../domain/courses.js';
import { courseProgress } from '../application/course-progress.js';
import { byId as $ } from './dom.js';

// A small elevation profile for the descent, plan views for turning courses.
function routePreview(course) {
  const profile = course.id === 3;
  const values = course.gates.map(g => profile ? g.height : g.right);
  const middle = (Math.max(...values) + Math.min(...values)) / 2;
  const scale = Math.min(profile ? 6 : 1.4, 30 / (Math.max(...values) - Math.min(...values) || 1));
  const points = course.gates.map((g,i) => [
    5 + g.forward/course.length*94, 22 - (values[i] - middle)*scale,
  ]);
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 106 44');
  svg.setAttribute('aria-hidden','true');
  const line = document.createElementNS(svg.namespaceURI,'polyline');
  line.setAttribute('points',points.join(' '));
  line.setAttribute('fill','none');
  line.setAttribute('stroke','currentColor');
  line.setAttribute('stroke-width','2');
  svg.append(line);
  for (const [x,y] of points) {
    const circle = document.createElementNS(svg.namespaceURI,'circle');
    circle.setAttribute('cx',x);
    circle.setAttribute('cy',y);
    circle.setAttribute('r',3.1);
    circle.setAttribute('fill','#ffdb81');
    svg.append(circle);
  }
  return svg;
}

export function coursePicker() {
  const progress = courseProgress(() => window.localStorage);
  const dialog = $('courses'), button = $('pick-course');
  if (!dialog) return { progress, refresh() {} };
  const rows = courses.map(course => {
    const row = document.createElement('button');
    row.type = 'button';
    const title = document.createElement('b'), meta = document.createElement('small');
    title.textContent = course.id + '　' + course.name;
    row.append(title,meta,routePreview(course));
    $('course-list').append(row);
    row.onclick = () => {
      progress.choose(course.id);
      dialog.close();
      button.dispatchEvent(new Event('change'));
    };
    return { row,meta,course };
  });
  button.onclick = () => {
    $('course-count').textContent = progress.cleared + ' / ' + courses.length + ' 完走';
    for (const { row,meta,course } of rows) {
      const best = progress.best(course.id);
      const note = best < 0 ? '' : best === course.gates.length ? '　★ 全て中心' : '　✓ 中心 ' + best + '/' + course.gates.length;
      meta.textContent = course.required + '/' + course.gates.length + ' 通過　' + course.length + ' m' + note;
      row.setAttribute('aria-pressed', String(progress.current === course));
    }
    dialog.showModal();
    rows[progress.current.id - 1].row.focus();
  };
  return {
    progress,
    refresh(show) {
      button.hidden = !show;
      if (!show) return;
      const c = progress.current;
      button.textContent = 'コース変更　' + c.name + ' ›';
    },
  };
}
