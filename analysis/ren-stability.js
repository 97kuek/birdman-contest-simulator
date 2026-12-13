// node analysis/ren-stability.js matrix [modes] [perturbation] [finEfficiency]
// Local small-disturbance Jacobians at the 203 W free-air trim.
// node analysis/ren-stability.js matrix | Rscript -e 'd<-read.csv(file("stdin")); for (m in split(d,d$mode)) print(eigen(xtabs(value~row+col,m))$values)'
import { jonesCount, downStart, sideStart, transportCells } from '../src/domain/ren-wake.js';
import { createWake } from '../src/domain/ren-aerodynamics.js';
import { FlightSession } from '../src/application/flight-session.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { releaseState } from '../src/domain/aircraft-dynamics.js';
import { poweredFlightDynamics } from '../src/domain/powered-flight.js';
import { launchProfile } from '../src/domain/launch.js';
import { RAD_PER_RPM } from '../src/domain/units.js';

const profile = aircraftProfile('ren'), plane = profile.propulsion;
if (process.argv[2] === 'matrix') {
  const launch = launchProfile();
  const modes = process.argv[3] === undefined ? undefined : Number(process.argv[3]);
  const step = Number(process.argv[4] ?? 1e-5);
  if (!(step > 0 && Number.isFinite(step))) throw new RangeError('Invalid perturbation');
  const finEfficiency = process.argv[5] === undefined ? undefined : Number(process.argv[5]);
  const dynamics = poweredFlightDynamics(profile, launch, 'calm', 0, undefined, { modes, finEfficiency });
  const trim = { ...releaseState(launch, true, true, profile), height: 1e6, u: plane.speed, w: 0,
    omega: plane.rpm * RAD_PER_RPM };
  console.log('mode,row,col,value');
  // The even subspace has equal wing deflections and wake states. In the
  // odd subspace the right wing is the negative of the left. At symmetric
  // trim the two subspaces evolve independently.
  for (const [mode, rigid] of Object.entries({ longitudinal: ['u','w','pitch','q','omega'], lateral: ['v','bank','p','r'] })) {
    const sign = mode === 'longitudinal' ? 1 : -1;
    const first = sign === 1 ? downStart : sideStart;
    // External gust states are unforced in still air. Retain the intrinsic
    // motion, separation and tail transport coordinates only.
    const indices = createWake().map((_, i) => i).filter(i =>
      i < jonesCount ? i % 4 < 2 : i < downStart ? i % 2 === 0 : i >= first && i < first + transportCells);
    const variables = [...rigid, 'tip', 'tipRate', ...indices.map(i => 'wake' + i)];
    for (const col of variables) {
      const h = step * Math.max(1, Math.abs(trim[col] ?? 0));
      function rates(delta) {
        const s = { ...trim, wake: createWake() };
        if (rigid.includes(col)) s[col] += delta;
        s.leftTip = col === 'tip' ? delta : 0;
        s.leftTipRate = col === 'tipRate' ? delta : 0;
        s.rightTip = sign * s.leftTip;
        s.rightTipRate = sign * s.leftTipRate;
        for (const i of indices) if (col === 'wake' + i) {
          s.wake[i] = delta;
          if (i < jonesCount) s.wake[i + 2] = sign * delta;
          else if (i < downStart) s.wake[i + 1] = sign * delta;
        }
        const result = dynamics.rates(s, 0, 0, 0);
        result.tip = result.leftTip;
        result.tipRate = result.leftTipRate;
        for (const i of indices) result['wake' + i] = result.wake[i];
        return result;
      }
      const plus = rates(h), minus = rates(-h);
      for (const row of variables) console.log([mode, row, col, (plus[row]-minus[row])/(2*h)].join(','));
    }
  }
} else {
  // Prescribed ground run, same heading, neutral controls, 203 W after release.
  const hull = [[-1,-.45],[1,-.45],[7,.4],[0,.9,-16.1],[0,.9,16.1]];
  console.log('weather,seconds,ground_speed,airspeed,cg_height_change,vertical_speed,pitch_deg,rotor_rpm');
  for (const weather of ['calm','tail','head']) {
    const session = new FlightSession(hull, weather, undefined, undefined, 'ren');
    const run = session.startAttempt(), release = session.launch.duration;
    const h0 = run.advance(release,0,0).sample.height;
    for (let i = 0; i <= 200; i++) {
      const {sample:s} = run.advance(release+i/20,0,0,203);
      console.log([weather,i/20,s.groundSpeed,s.speed,s.height-h0,s.verticalSpeed,s.pitch*180/Math.PI,s.rpm].join(','));
    }
  }
}
