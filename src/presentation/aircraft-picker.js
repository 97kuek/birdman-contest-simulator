import { isPowered } from '../domain/aircraft-kind.js';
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

const powered = {
  nagoya: {
    name: '名大TT', shortTeam: '名古屋大学 AirCraft',
    trait: '瞬発力と切り返し',
    turnTip: '短く逆に入れて水平へ',
    year: 2016, category: '人力プロペラ機', pitchLabel: '水平尾翼',
  },
  ren: {
    name: '聯', shortTeam: '東北大学 Windnauts',
    trait: '持久力と回復',
    turnTip: '早めに逆に入れて水平へ',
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
  const trait = byId('aircraft-trait');
  trait.textContent = aircraftCards[id].trait ?? '';
  trait.hidden = !trait.textContent;
  byId('turn-tip').textContent = aircraftCards[id].turnTip ?? '';
  byId('aircraft-team').textContent = year ? shortTeam + '　' + year + '年機' : '自由設計';
  byId('broadcast-division').textContent = category + '部門';
  byId('broadcast-team').textContent = shortTeam;
  byId('pitch-label').textContent = pitchLabel;
}

export function bindAircraftPicker(initialId, isPreparing, select, glideOnly = false) {
  const available = only => Object.keys(aircraftCards).filter(id => id !== 'custom' && (!only || !isPowered(id)));
  let ids = available(glideOnly);
  let current = initialId;
  const previous = byId('aircraft-prev'), following = byId('aircraft-next');
  const card = document.querySelector('.aircraft-card');
  // A design enters the hangar only after the player actually flies it.
  // The arrows always lead to a stock aircraft.
  function neighbour(direction) {
    const index = ids.indexOf(current);
    if (index < 0) return direction < 0 ? ids.at(-1) : ids[0];
    return ids[(index + direction + ids.length) % ids.length];
  }
  function show() {
    showAircraft(current);
    byId('create-glider').hidden = isPowered(current);
    previous.hidden = ids.length===2 && current!=='custom';
    previous.title = aircraftCards[neighbour(-1)].name;
    following.title = aircraftCards[neighbour(1)].name;
    previous.setAttribute('aria-label', '前の機体　' + previous.title);
    following.setAttribute('aria-label', '次の機体　' + following.title);
  }
  let loading = false;
  const controls = [previous, following, byId('create-glider'), byId('show-ranking'),
    byId('mode-distance'), byId('mode-rings')];
  function setLoading(value) {
    loading = value;
    for (const control of controls) control.disabled = value;
  }
  async function step(direction) {
    if (!isPreparing() || loading) return;
    const next = neighbour(direction);
    setLoading(true);
    try {
      if (await select(next)) {
        current = next;
        show();
        if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
          card.animate([{ opacity: 0, translate: (direction * 20) + 'px 0' }, { opacity: 1, translate: '0' }],
            { duration: 240, easing: 'ease-out' });
        }
      }
    } finally {
      setLoading(false);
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
    if (Math.abs(dx) >= 32 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? following : previous).click();
  });
  for (const [button, direction] of [[previous, -1], [following, 1]]) {
    button.disabled = false;
    button.onclick = () => step(direction);
  }
  bindButtonShortcuts([previous, following], () => isPreparing() && !document.querySelector('dialog[open], :popover-open'));
  show();
  return (only,id=current) => {
    ids = available(only);
    current = id;
    show();
  };
}
