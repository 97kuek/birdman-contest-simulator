import { bindButtonShortcuts, byId } from './dom.js';

const gliders = {
  ryukai: {
    name: '竜海', university: '東京理科大学', team: '鳥人間サークル鳥科', shortTeam: '東京理科大学・鳥科',
    year: 2025, category: '滑空機', pitchLabel: '体重移動', feature: '体重移動で操縦',
  },
  qx25: {
    name: 'QX-25', university: '九州大学', team: '鳥人間チーム', shortTeam: '九州大学',
    year: 2025, category: '滑空機', pitchLabel: '前後操縦', feature: '昇降舵と体重移動',
  },
};

const powered = import.meta.env?.PROD ? {} : {
  ren: {
    name: '聯', university: '東北大学', team: 'Windnauts', shortTeam: '東北大学 Windnauts',
    year: 2023, category: '人力プロペラ機', pitchLabel: '水平尾翼',
  },
};

export const aircraftCards = {
  ...gliders,
  ...powered,
  custom: {
    name: '自作機', university: '自由設計', team: '練習機', shortTeam: '自作機',
    category: '滑空機', pitchLabel: '体重移動', feature: '翼・重心・配色を調整',
  },
};

function showAircraft(id) {
  const { name, university, team, shortTeam, category, pitchLabel } = aircraftCards[id];
  document.title = name + ' | 鳥人間コンテストシミュレーター';
  byId('aircraft-name').textContent = name;
  byId('aircraft-university').textContent = university;
  byId('aircraft-team').textContent = team;
  byId('aircraft-class').textContent = aircraftCards[id].feature ?? category;
  byId('broadcast-division').textContent = category + '部門';
  byId('broadcast-team').textContent = shortTeam;
  byId('pitch-label').textContent = pitchLabel;
}

export function bindAircraftPicker(initialId, isPreparing, select) {
  const ids = Object.keys(aircraftCards);
  let index = ids.indexOf(initialId);
  const previous = byId('aircraft-prev'), following = byId('aircraft-next');
  const card = document.querySelector('.aircraft-card');
  const dots = document.createElement('div');
  dots.className = 'aircraft-index';
  dots.setAttribute('aria-hidden', 'true');
  card.append(dots);
  for (const id of ids) dots.append(document.createElement('i'));
  function show() {
    showAircraft(ids[index]);
    byId('create-glider').hidden = ids[index] === 'custom' || ids[index] === 'ren';
    for (const [i, dot] of Array.from(dots.children).entries()) dot.classList.toggle('selected', i === index);
    previous.title = aircraftCards[ids[(index + ids.length - 1) % ids.length]].name;
    following.title = aircraftCards[ids[(index + 1) % ids.length]].name;
  }
  let loading = false;
  const create = byId('create-glider');
  async function step(direction, custom = false) {
    if (!isPreparing() || loading) return;
    const next = custom ? ids.indexOf('custom') : (index + direction + ids.length) % ids.length;
    loading = previous.disabled = following.disabled = create.disabled = true;
    try {
      if (await select(ids[next])) {
        index = next;
        show();
        if (custom) byId('edit-design').click();
        else if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
          card.animate([{ opacity: 0, translate: (direction * 20) + 'px 0' }, { opacity: 1, translate: '0' }],
            { duration: 240, easing: 'ease-out' });
        }
      }
    } finally {
      loading = previous.disabled = following.disabled = create.disabled = false;
    }
  }
  create.onclick = () => step(-1,true);
  for (const [button, direction] of [[previous, -1], [following, 1]]) {
    button.disabled = false;
    button.onclick = () => step(direction);
  }
  bindButtonShortcuts([previous, following], () => isPreparing() && !document.querySelector('dialog[open], :popover-open'));
  show();
}
