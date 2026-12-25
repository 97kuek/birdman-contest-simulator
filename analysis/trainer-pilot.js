// Compare an unobserved foot-rest travel against a measured moment demand.
// No telemetry or fitted commands are imported into the game.
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { launchProfile } from '../src/domain/launch.js';
import { trainerLaunch } from '../src/domain/trainer-launch.js';
import { pilotMoments, pronePose } from '../src/domain/trainer-pilot.js';
import { readFlightInstruments } from '../src/domain/flight-instruments.js';
import { rampSample } from '../src/application/flight-session.js';
import { readTatsumiLog } from './tatsumi-log.js';

const p=aircraftProfile('custom');
const mm=p.trainer.pilot/p.mass*1000;
const round=n=>+n.toFixed(2);
const neutral=pronePose(0);
console.table([0,25,50,75,100].map(limit=>{
  const a=pronePose(-.1,limit/1000), b=pronePose(.1,limit/1000);
  const forward=mm*(a.x-neutral.x),aft=mm*(b.x-neutral.x);
  return {limit,hipMin:round(a.travel*1000),hipMax:round(b.travel*1000),
    forward:round(forward),aft:round(aft),Nm:round(1.093*aft),shortfall:round(75.6-1.093*aft)};
}));
console.table([-.3,-.2,-.14,0,.18].map(t=>({t,cgMM:round(pilotMoments(0,t).dx*mm)})));
if(process.argv[2]) {
  const log=readTatsumiLog(process.argv[2]);
  const rms=a=>Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length);
  const rows=log.filter(r=>r.time>=3.15 && r.time<=3.70);
  console.table([.9,1,1.05,1.1,1.15,1.2,1.25].map(push=>{
    const launch=trainerLaunch(p,launchProfile(push,0,0,p.deckClearance,p.mass));
    const at=t=>rampSample(launch,'reference',launch.duration+t,0,p);
    const speed=t=>readFlightInstruments(at(t)).airspeed;
    const s=at(0);
    const error=origin=>round(rms(rows.map(r=>speed(Math.min(0,r.time-origin))-r.speed)));
    return {push,run:round(launch.duration),ground:round(s.groundSpeed),pitot:round(speed(0)),
      pitch:round(s.pitch*180/Math.PI),q:round(s.pitchRate*180/Math.PI),
      early:error(3.7),rms:error(3.9),late:error(4.1)};
  }));
}
