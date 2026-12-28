import { isPowered } from '../domain/aircraft-kind.js';
import { bindButtonShortcuts, byId } from './dom.js';

const gliders = {
  ryukai: {
    name: '竜海', shortTeam: '東京理科大学・鳥科', trait: 'ゆるやかに反応',
    year: 2025, category: '滑空機', pitchLabel: '体重移動',
  },
  qx25: {
    name: 'QX-25', shortTeam: '九州大学', trait: 'すばやく反応',
    year: 2025, category: '滑空機', pitchLabel: '前後操縦',
  },
};

const powered = {
  nagoya: {
    name: '名大TT', shortTeam: '名古屋大学 AirCraft',
    trait: '切り返しが速い',
    turnTip: '短く逆に入れて水平へ',
    year: 2016, category: '人力プロペラ機', pitchLabel: '水平尾翼',
  },
  ren: {
    name: '聯', shortTeam: '東北大学 Windnauts',
    trait: '持久力が強み',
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
  byId('aircraft-name').hidden = id !== 'custom';
  byId('turn-tip').textContent = aircraftCards[id].turnTip ?? '';
  byId('aircraft-team').textContent = year ? shortTeam + '　' + year + '年機' : '自由設計';
  byId('broadcast-division').textContent = category + '部門';
  byId('broadcast-team').textContent = shortTeam;
  byId('pitch-label').textContent = pitchLabel;
}

export function bindAircraftPicker(initialId, isPreparing, select, direct = false) {
  const division = byId('division-menu'), back = byId('division-back');
  const choices = [byId('choose-glider'), byId('choose-powered')];
  const slots = [byId('aircraft-prev'), byId('aircraft-next')];
  const card = document.querySelector('.aircraft-card');
  const controls = [...slots, ...choices, back, byId('create-glider'), byId('show-ranking'),
    byId('mode-distance'), byId('mode-rings'), byId('difficulty'), byId('stamps-open')];
  const fleet = [Object.keys(gliders), Object.keys(powered)];
  const last = fleet.map(ids => ids[0]);
  let current = initialId, loading = false;
  const group = () => isPowered(current) ? 1 : 0;

  function show(id) {
    current = id;
    const category = group();
    if (id !== 'custom') last[category] = id;
    byId('create-glider').hidden = isPowered(id);
    for (const [i, button] of slots.entries()) {
      const option = fleet[category][i];
      const { name, trait } = aircraftCards[option];
      button.textContent = name;
      button.dataset.trait = trait;
      button.setAttribute('aria-pressed', String(option === id));
    }
    showAircraft(id);
  }

  function preview(index, audible = false) {
    if (loading) return;
    const next = index ? 'powered' : 'glider';
    const changed = division.dataset.preview !== next;
    division.dataset.preview = next;
    division.dataset.aircraft = last[index];
    if (changed && audible) document.dispatchEvent(new CustomEvent('division-preview', {detail:next}));
  }

  function openPicker(open) {
    if (!open) preview(group());
    division.hidden = open;
    byId('setup-scroll').inert = !open;
    byId('setup-launch').inert = !open;
    byId('flight-settings').setAttribute('aria-label', open ? '機体選択' : '種目選択');
    if (!open) document.title = 'びわ湖グライド';
  }

  function setLoading(value) {
    loading = value;
    for (const control of controls) control.disabled = value;
  }
  async function pick(button, id) {
    if (!isPreparing() || loading) return;
    byId('loading').hidden = true;
    const entering = !division.hidden;
    const restoreFocus = button.matches(':focus-visible');
    if (id !== current) {
      setLoading(true);
      button.setAttribute('aria-busy','true');
      try {
        if (!await select(id)) return;
      } finally {
        setLoading(false);
        button.removeAttribute('aria-busy');
        if (restoreFocus) button.focus({ preventScroll:true });
      }
    }
    show(id);
    if (entering) {
      openPicker(true);
      if (restoreFocus) slots[fleet[group()].indexOf(id)].focus({ preventScroll:true });
    }
  }

  // A drag on the 3D model still orbits the hangar. Capture the touch on
  // the original button so an ordinary tap retains its native click.
  let swipe, swiped = false;
  card.addEventListener('pointerdown', event => {
    if (!event.isPrimary || loading) return;
    swiped = false;
    if (event.pointerType === 'mouse') return;
    event.target.setPointerCapture(event.pointerId);
    swipe = {id:event.pointerId, x:event.clientX, y:event.clientY};
  });
  card.addEventListener('lostpointercapture', () => { swipe = null; });
  card.addEventListener('pointerup', event => {
    if (event.pointerId !== swipe?.id) return;
    const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) < 32 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
    swiped = true;
    const index = fleet[group()].indexOf(current);
    slots[index < 0 ? Number(dx > 0) : 1 - index].click();
  });
  const available = () => isPreparing() && !loading &&
    !document.querySelector('dialog[open], :popover-open, .workspace[inert]');
  for (const [i, choice] of choices.entries()) {
    // Enter always opens the visible preview. Use real mouse movement, since
    // scaling a button under a stationary pointer also fires pointerenter.
    choice.onfocus = () => preview(i, true);
    choice.onpointermove = event => {
      if (event.pointerType === 'mouse' && document.activeElement !== choice && available()) {
        choice.focus({preventScroll:true});
      }
    };
    choice.onpointerdown = () => {
      if (!available()) return;
      preview(i);
      choice.focus({preventScroll:true});
    };
    choice.onclick = () => pick(choice, last[i]);
    const button = slots[i];
    button.onclick = event => {
      if (swiped && event?.detail) return;
      return pick(button, fleet[group()][i]);
    };
  }
  back.onclick = () => {
    openPicker(false);
    choices[group()].focus({preventScroll:true});
  };
  bindButtonShortcuts(choices, () => !division.hidden && available(), button => button.focus({preventScroll:true}));
  bindButtonShortcuts([...slots,back], available, button => {
    if (division.hidden) {
      button.focus({preventScroll:true});
      button.click();
    } else if (button !== back) choices[slots.indexOf(button)].focus({preventScroll:true});
  });
  setLoading(false);
  show(initialId);
  openPicker(direct);
  return id => {
    show(id);
    openPicker(true);
  };
}
