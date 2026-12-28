import { RAMP_LENGTH } from '../domain/launch.js';
import { stamina } from '../domain/ren-practice.js';
import { RADIANS_PER_DEGREE as rad } from '../domain/units.js';

const limit = n => Math.max(-1, Math.min(1, n));
const rise = (n, a, b) => {
  const x = Math.max(0,limit((n-a)/(b-a)));
  return x*x*(3-2*x);
};

// Use the solver's margin to peak lift on the more heavily loaded wing.
// Replay, sound and the eye mount all use the same flight sample.
export function buffetAt(s) {
  if (!(s?.t >= .25) || !Number.isFinite(s.stallExcess)) return 0;
  return Math.max(0,limit((s.stallExcess / rad + 2) / 2.5));
}

// One release envelope for the eye and stereo airflow. Run along the
// actual deck (including early lift-off), then follow aircraft time so
// seeking and variable frame rates never stretch the impulse.
export function departureCues(s) {
  if (s?.rampTravel != null) {
    const length = s.releaseTravel ?? RAMP_LENGTH;
    if (!(length > 0 && s.rampTravel > 0)) return null;
    const run = Math.min(1,s.rampTravel/length);
    // For a standing start, speed grows with sqrt(distance). Respond
    // to the first shove even on the longer pedal-powered run.
    const drive = Math.sqrt(run);
    const loaded = rise(drive,0,.062);
    const push = loaded*(1-rise(drive,.065,.24));
    const tuck = (.32*loaded+.68*rise(drive,.068,.66))*(1-rise(run,.66,1));
    return {
      drive, wide:rise(run,0,1), air:rise(run,.46,1),
      lag:.014*push+.006*tuck, dip:.11*tuck-.026*push, heave:-.014*tuck+.004*push,
    };
  }
  if (!(s?.t >= 0 && s.t < 1.18)) return null;
  const rebound = Math.sin(Math.PI*rise(s.t,0,.74));
  return {
    drive:1-rise(s.t,0,.30), wide:1-rise(s.t,.08,1.18), air:1-rise(s.t,.07,.73),
    lag:-.004*rebound, dip:-.044*rebound, heave:.007*rebound,
  };
}

export function glideCues(s) {
  if (!(s?.t >= 0)) return null;
  const t = s.t, air = Math.max(0,s.speed ?? 0);
  const powered=s.watts!=null;
  const pressure = rise(air,3,powered?10:14);
  const tired = s.effort != null ? 1-rise(stamina(s.reserve),.015,.24) : 0;
  const shudder = tired*(.6+.4*rise(s.effort??0,120,250))*(.7+.3*Math.sin(9*t));
  const skim = (1-rise(s.bottomHeight ?? 10,.12,3.7))*rise(s.groundSpeed ?? air,2,10);
  const drift = limit((s.sideslipDeg ?? 0)/9);
  const buffet = buffetAt(s);
  const left = s.wing?.leftTipRate ?? 0, right = s.wing?.rightTipRate ?? 0;
  const bend = limit((left+right)*.42);
  const twist = limit((right-left)*.56);
  const loading = Math.max(Math.abs(bend),Math.abs(twist));
  // A sprung eye point, not an extra force or change of trim. Radians
  // and metres are deliberately small to keep the near LCD stable.
  const flutter = .78 + .22*Math.sin(13.4*t+.8);
  const vibration = .67*Math.sin(58.43*t)+.33*Math.sin(79.3*t+.56);
  const release = Math.exp(-t*3.1)*Math.sin(t*16);
  const amplitude = .00038*pressure+.0016*loading+.0056*buffet*flutter+.0015*shudder;
  const riseRate = limit((s.pitchRate ?? 0)/.35);
  // The pilot rig already moves the eye fore and aft. Let the neck tuck
  // as the pilot leans forward and open slightly on the pull back.
  const lean = limit((s.bodyShift ?? 0)/.1)*rise(t,0,.32);
  return {
    time:t, pull:riseRate*pressure, skim, drift, pressure, loading, buffet, twist, flutter,
    pitch: .009*release - .009*riseRate + .0025*bend + amplitude*vibration + .004*lean,
    roll: .004*twist + .012*limit((s.rollRate ?? 0)/.38) + amplitude*.43*Math.sin(46.2*t),
    yaw: -.008*drift + .003*twist,
    heave: .0012*bend + .0008*release + amplitude*.24*vibration + .0008*lean,
  };
}

// Water velocity is relative to the first part that touched the wave.
// A wing strike throws spray on one side, away from the pilot's face.
export function splashCues(strikeSpeed, groundSpeed, side) {
  const power = .24+.47*rise(strikeSpeed,.12,2.7)+.29*rise(groundSpeed,3,13);
  const offset = limit(side/3);
  return { power, offset, spray:power*(1-.62*Math.abs(offset)) };
}
