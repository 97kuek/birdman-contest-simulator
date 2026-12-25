// Run the same pilot commands against the playable custom glider and deck.
import { readModel } from './model-fixture.js';
import { createPlatform } from '../src/rendering/platform.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { designLoads } from '../src/domain/aircraft-dynamics.js';
import { FlightSession } from '../src/application/flight-session.js';
import { RANKED_WIND } from '../src/application/competition.js';

const deck = createPlatform({shoreDistance:168},await readModel('biwa-platform.glb.gz'));
const build = trainerModel();
const sweep=process.argv.includes('--sweep');
const conditions=sweep?['day-easy','day-normal','night-easy']:['day-easy'];
const mounts=[-80,-70,-60,-50,-40,-20,0,20,40,60,80];
const configurations = sweep?Object.fromEntries(mounts.map(mount=>[mount+' mm',{mount}])):{
  標準:{}, 短翼:{span:22}, 長翼:{span:28},
  搭乗前:{seat:-50}, 搭乗後:{seat:50}, 主翼前:{mount:-50}, 主翼後:{mount:50},
  長翼調整:{span:28,seat:20,mount:10},
};
const results = [];
for (const weather of conditions) for (const [name,design] of Object.entries(configurations)) {
  const p = aircraftProfile('custom',design), hull = modelHull(build(p));
  const session = new FlightSession(hull,weather,()=>RANKED_WIND,undefined,'custom',deck.userData.contact(hull),{design});
  const {margin,wing,cgPercent,npPercent,stallSpeed} = designLoads(p);
  for (const pull of [0,1]) {
    const attempt=session.startAttempt();
    const release=session.launch.duration;
    let state;
    for (const [t,command] of [[.4,0],[2.6,pull],[120,0]]) {
      state=attempt.advance(release+t,command,0);
      if (state.phase!=='release' && state.phase!=='glide') break;
    }
    const {run} = state;
    const at = t => run?.samples.find(s=>s.t>=t);
    const stalled = run?.samples.reduce((seconds,s,i,all) => seconds +
      (i && all[i-1].stallExcess>0 ? s.t-all[i-1].t : 0),0);
    results.push({weather,name,pull,kg:p.mass.toFixed(1),cg:cgPercent.toFixed(2),np:npPercent.toFixed(2),
      margin:margin.toFixed(2),vs:stallSpeed.toFixed(2),stallSec:stalled?.toFixed(2),flex:wing.leftTip.toFixed(2),
      speed:session.launch.speed.toFixed(2),pitch2:at(2)?(at(2).pitch*180/Math.PI).toFixed(1):'-',
      height5:at(5)?.height.toFixed(2)??'-',seconds:run?.duration.toFixed(1),metres:run?.distance.toFixed(2)??state.phase});
  }
}
console.table(results);
