import { stableGlide } from '../domain/glide-state.js';

// These calls read the flight. They never feed back into the solver or score.
// Give the pilot time to react to sink, not simply to a low reading.
// A level skim is desirable. Pulling up early or near stall wastes speed.
export function flareWindow(s, cruise, reading) {
  if (reading?.approach === 'imminent' || reading?.stall) return false;
  const h=s.bottomHeight, sink=-s.verticalSpeed;
  return s.t>3 && h>.25 && h<=1.4 && sink>.14 && h>1.05*sink && h<=2.2*sink &&
    s.speed>=cruise-.45 && s.speed<=cruise+1 && (s.pitchRate??0)<.025 &&
    s.stallExcess<-.02 && Math.abs(s.bank??0)<.12;
}

const PITCH = .18, TURN = .3;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// Identify a technique only from the pilot's own recent input and the response
// that followed it. Neutral controls never earn a mark, however steady the
// airframe is. Each mark is found once: clean (pull-up after the launch dip),
// steady (correction into stable cruise), crosswind (rudder against the drift
// that stops it) and stretch (pull near the water that reduces the sink).
export function pilotMarks(cruise) {
  const done = new Set();
  let prev, pull = false, descent = 0, rate = 0;
  let steady, correction, steadyMark, drift, flare;
  return function read(s, pitch = 0, turn = 0) {
    const { t, speed, verticalSpeed: v, bank = 0, bottomHeight: h, stallExcess, track, crosswind } = s;
    const stalled = stallExcess > 0;
    const level = Math.abs(bank) < .12 && !stalled && h > 0;
    const stable = h > 0 && stableGlide(speed, cruise, v, bank, stallExcess);
    let mark;
    const found = (id, data) => {
      if (mark || done.has(id)) return false;
      done.add(id);
      mark = { id, t, ...data };
      return true;
    };

    if (t < 3 && pitch > PITCH) pull = true;
    if (t < 3 && v < 0) descent = Math.max(descent, -v);
    if (t > .85 && t < 5 && pull && descent > .7 && level &&
        h > 3 && v + descent > .45 && Math.abs(v) < .65 && speed > cruise - .6)
      found('clean', { sink: descent });

    if (Math.abs(pitch) > PITCH && !stable) correction = t;
    steady = stable ? steady ?? t : undefined;
    if (steadyMark && steadyMark.start === steady) steadyMark.seconds = t - steady;
    if (steady != null && correction != null && steady - correction <= 3 && t - steady >= 2 &&
        found('steady', { start: steady, seconds: t - steady })) steadyMark = mark;

    if (prev && Number.isFinite(track) && Number.isFinite(prev.track) && t > prev.t) {
      const raw = wrap(track - prev.track) / (t - prev.t);
      rate += (raw - rate) * Math.min(1, (t - prev.t) / .6);
    }
    // Positive turn input yaws right and raises the track angle.
    if (Math.abs(turn) > TURN && !(Math.abs(prev?.turn ?? 0) > TURN) && Math.abs(crosswind) >= .8 &&
        Math.abs(rate) >= .02 && turn * rate < 0) drift = { t, rate: Math.abs(rate) };
    if (drift) {
      if (stalled || Math.abs(bank) > .2 || t - drift.t > 4) drift = undefined;
      else if (t - drift.t >= .8 && level && Math.abs(rate) <= Math.max(.01, drift.rate * .5) &&
        found('crosswind', { from: drift.rate, to: Math.abs(rate) })) drift = undefined;
    }

    if (!flare && t > 3 && pitch > PITCH && h > 0 && h < 2.5 && v < -.17 &&
        (!(prev?.pitch > PITCH) || prev.h >= 2.5)) flare = { t, v };
    if (flare) {
      if (stalled || t - flare.t > 2) flare = undefined;
      else if (v - flare.v >= Math.min(.3,-flare.v*.85) && h>0 && level && found('stretch', { from: -flare.v, to: Math.max(0, -v) })) flare = undefined;
    }

    prev = { t, track, turn, pitch, h };
    return mark;
  };
}

const CALLS = { clean: 'ナイス引き起こし！', steady: '修正して安定巡航！', crosswind: '当て舵で横風修正！', stretch: 'ナイス伸ばし！' };
// Reuse the existing team and menu sounds for the new marks.
const CUES = { crosswind: 'steady', stretch: 'clean' };

export function skillQuiet(s, reading, busy) {
  if (busy || reading.low || reading.stall) return true;
  return (s.bottomHeight ?? s.height) <= 1.5 || s.stallExcess > 0 ? 'low' : false;
}

// quiet: true silences every call. 'low' (near the water or stalled) still
// lets the landing stretch through. turn is the rudder input, right positive.
export function glideSkills(cruise) {
  const read = pilotMarks(cruise);
  const pending = [];
  let skim, skimmed = false, skimShown = false, last = -Infinity;
  return function observe(s, elevator, quiet = false, turn = 0) {
    const { t, bank = 0, bottomHeight: h, verticalSpeed: v, pathLength: d } = s;
    const mark = read(s, elevator, turn);
    if (mark) pending.push(mark);
    const level = Math.abs(bank) < .12 && !(s.stallExcess > 0) && h > 0;
    skim = level && h < 1 && v > -.65 ? skim ?? d : undefined;
    if (d - skim >= 16) skimmed = true;
    while (pending.length && t - pending[0].t > 3) pending.shift();
    if (quiet === true || t - last < 3.1) return;
    const next = pending.findIndex(m => !quiet || m.id === 'stretch');
    if (next >= 0) {
      const [{ id }] = pending.splice(next, 1);
      last = t;
      return { id, text: CALLS[id], ...(CUES[id] && { cue: CUES[id] }) };
    }
    if (quiet || skimShown || !skimmed) return;
    skimShown = true;
    last = t;
    return { id: 'skim', text: '水面すれすれ！' };
  };
}

// Compare the lowest CG height reached in the first five seconds, at the
// same 4 Hz resolution on both flights. Do not infer a pilot action.
export function openingGain(current,last) {
  if (!last || current.cm <= last.cm || Math.min(current.points.at(-1)[0],last.points.at(-1)[0])<5) return;
  const low = trace => Math.min(...trace.points.filter(p=>p[0]<=5).map(p=>p[1]));
  const gain = low(current)-low(last);
  if (gain >= .5) return '最初の5秒　最低高度が前回より '+gain.toFixed(1)+' m 上！';
}
