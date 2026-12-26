import { bindButtonShortcuts, byId } from './dom.js';

const gliders = {
  ryukai: {
    name: '竜海', shortTeam: '東京理科大学・鳥科',
    year: 2025, category: '滑空機', pitchLabel: '体重移動',
  },
  qx25: {
    name: 'QX-25', shortTeam: '九州大学',
    year: 2025, category: '滑空機', pitchLabel: '前後操縦',
  },
};

const powered = import.meta.env?.PROD ? {} : {
  ren: {
    name: '聯', shortTeam: '東北大学 Windnauts',
    year: 2023, category: '人力プロペラ機', pitchLabel: '水平尾翼',
  },
};

export const aircraftCards = {
  ...gliders,
  ...powered,
  custom: {
    name: '自作機', shortTeam: '自作機',
    category: '滑空機', pitchLabel: '体重移動',
  },
};

function showAircraft(id) {
  const { name, year, shortTeam, category, pitchLabel } = aircraftCards[id];
  document.title = name + ' | びわ湖グライド';
  byId('aircraft-name').textContent = name;
  const feature = byId('aircraft-feature');
  if (feature) feature.textContent = {ryukai:'体重でゆるやかに',qx25:'尾翼でキビキビ',custom:'自分好みの飛び方'}[id] ?? '';
  byId('aircraft-team').textContent = year ? shortTeam + '　' + year + '年機' : '自由設計';
  byId('broadcast-division').textContent = category + '部門';
  byId('broadcast-team').textContent = shortTeam;
  byId('pitch-label').textContent = pitchLabel;
}

export function bindAircraftPicker(initialId, isPreparing, select, glideOnly = false) {
  const available = only => Object.keys(aircraftCards).filter(id => !only || id !== 'ren');
  let ids = available(glideOnly);
  let index = ids.indexOf(initialId);
  const previous = byId('aircraft-prev'), following = byId('aircraft-next');
  const card = document.querySelector('.aircraft-card');
  function show() {
    showAircraft(ids[index]);
    card.dataset.series = String(index+1).padStart(2,'0');
    byId('create-glider').hidden = ids[index] === 'custom' || ids[index] === 'ren';
    previous.title = aircraftCards[ids[(index + ids.length - 1) % ids.length]].name;
    following.title = aircraftCards[ids[(index + 1) % ids.length]].name;
    previous.setAttribute('aria-label', '前の機体　' + previous.title);
    following.setAttribute('aria-label', '次の機体　' + following.title);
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
  // Only the nameplate swipes. A drag on the glider still orbits the hangar camera.
  let swipe;
  card.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.pointerType === 'mouse' || loading) return;
    card.setPointerCapture(event.pointerId);
    swipe = {id:event.pointerId, x:event.clientX, y:event.clientY};
  });
  card.addEventListener('lostpointercapture', () => { swipe = null; });
  card.addEventListener('pointerup', event => {
    if (event.pointerId !== swipe?.id) return;
    const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) >= 32 && Math.abs(dx) > Math.abs(dy) * 1.5) step(-Math.sign(dx));
  });
  create.onclick = () => step(-1,true);
  for (const [button, direction] of [[previous, -1], [following, 1]]) {
    button.disabled = false;
    button.onclick = () => step(direction);
  }
  bindButtonShortcuts([previous, following], () => isPreparing() && !document.querySelector('dialog[open], :popover-open'));
  show();
  return only => {
    const current = ids[index];
    ids = available(only);
    index = ids.indexOf(current);
    show();
  };
}
