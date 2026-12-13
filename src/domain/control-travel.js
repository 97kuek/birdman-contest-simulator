// Rates describe pilot travel. The cable linkage adds no artificial delay.
function travel(angle, input, seconds, limit, control, area) {
  if (!limit) return 0;
  const target = input * limit;
  if (!control || angle === target) {
    if (area) area.sum += target * seconds;
    return target;
  }
  const { pressDegPerSecond, returnDegPerSecond } = control;
  if (angle * target < 0) {
    const centreTime = Math.abs(angle) / returnDegPerSecond;
    if (seconds <= centreTime) {
      const end = angle - Math.sign(angle) * seconds * returnDegPerSecond;
      if (area) area.sum += (angle + end) * seconds / 2;
      return end;
    }
    if (area) area.sum += angle * centreTime / 2;
    seconds -= centreTime;
    angle = 0;
  }
  const rate = Math.abs(target) > Math.abs(angle) ? pressDegPerSecond : returnDegPerSecond;
  const delta = target - angle;
  const end = Math.abs(delta) <= seconds * rate ? target : angle + Math.sign(delta) * seconds * rate;
  if (area) {
    const ramp = Math.min(seconds, Math.abs(delta) / rate);
    area.sum += (angle + end) * ramp / 2 + end * (seconds - ramp);
  }
  return end;
}

// Integrate each linkage once. Aerodynamic loads use the mean angle,
// while collision geometry and the next step need the endpoint angle.
// The endpoint may overwrite the starting angles during rollout.
export function advanceControls(from, to, pitch, turn, seconds, profile, history, start, mean) {
  const elevator = from.elevatorDeg ?? 0, rudder = from.rudderDeg ?? 0;
  const area = mean && { sum: 0 };
  const { elevatorLimitDeg, elevatorControl, rudderLimitDeg, rudderControl } = profile;
  to.elevatorDeg = history
    ? replayControl(elevator, start, start + seconds, history.inputs, elevatorLimitDeg, elevatorControl, area)
    : travel(elevator, pitch, seconds, elevatorLimitDeg, elevatorControl, area);
  if (mean) {
    mean.elevatorDeg = seconds && (history || elevator !== to.elevatorDeg) ? area.sum / seconds : elevator;
    area.sum = 0;
  }
  to.rudderDeg = history
    ? replayControl(rudder, start, start + seconds, history.turnInputs, rudderLimitDeg, rudderControl, area)
    : travel(rudder, turn, seconds, rudderLimitDeg, rudderControl, area);
  if (mean) mean.rudderDeg = seconds && (history || rudder !== to.rudderDeg) ? area.sum / seconds : rudder;
  return to;
}

export function recordCommand(log, key, value, start, end) {
  const last = log.at(-1);
  if (last?.[key] === value && last.end === start) last.end = end;
  else log.push({ start, end, [key]: value });
}

// Only the first pending tick can contain changes. Do not split a steady
// command at display frame boundaries, even when they fall within a tick.
export function controlHistory(inputs, turnInputs, time = 0) {
  function append(log, direction, start, until) {
    if (direction) recordCommand(log, 'direction', direction, time, until);
    const last = log.at(-1);
    return last?.end > start && (last.start > start || last.end < until);
  }

  return {
    inputs, turnInputs,
    get time() { return time; },
    record(start, until, pitch, turn) {
      const elevatorChanged = append(inputs, pitch, start, until);
      const rudderChanged = append(turnInputs, turn, start, until);
      time = until;
      return elevatorChanged || rudderChanged;
    },
    trim(end) {
      for (const log of [inputs, turnInputs]) {
        while (log.at(-1)?.start >= end) log.pop();
        if (log.at(-1)?.end > end) log.at(-1).end = end;
      }
    },
  };
}

// Recorded intervals are ordered and disjoint. Long powered flights can have
// thousands of input edges before the sampled pose.
function firstAfter(inputs, time) {
  let lo = 0, hi = inputs.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (inputs[mid].end <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function heldCommand(inputs, time) {
  if (!inputs?.length) return;
  const command = inputs[firstAfter(inputs, time)];
  if (command && command.start <= time) return command;
}

// Replay starts at a sampled deflection. Apply any intervening input edges
// so even a tap that fits between two 20 Hz samples is visible when scrubbing.
export function replayControl(angle, cursor, time, inputs, limit, control, area) {
  if (!limit) return 0;
  for (let i = firstAfter(inputs, cursor); i < inputs.length; i++) {
    const input = inputs[i];
    if (input.start >= time) break;
    if (input.start > cursor) {
      angle = travel(angle, 0, input.start - cursor, limit, control, area);
      cursor = input.start;
    }
    const end = Math.min(time, input.end);
    angle = travel(angle, input.direction, end - cursor, limit, control, area);
    cursor = end;
  }
  return travel(angle, 0, time - cursor, limit, control, area);
}
