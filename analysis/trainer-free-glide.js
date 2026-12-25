// Isolate steady trim and longitudinal damping from takeoff and lake height.
// Apply the same force law at both midpoint stages. No speed tracking or
// constraints after initialization. A virtual altitude allows a long run.
import { glideEquilibrium } from '../src/domain/trainer-stability.js';
import { advanceState, STEPS_PER_SECOND, SAMPLES_PER_SECOND, createFlight, FLIGHT_LIMIT_SECONDS } from '../src/domain/flight.js';
import { trainerTrim } from '../src/domain/trainer-trim.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

function glideStart(profile,offset,centre=true) {
  const trim=trainerTrim(profile);
  const {speed}=trim;
  const {s:state,launch,flow,path}=glideEquilibrium(profile,trim);
  // This experiment keeps the pilot centred despite tail angle rounding.
  Object.assign(state,{bodyShift:centre ? 0 : state.bodyShift,u:(speed+offset)*Math.cos(path),w:(speed+offset)*Math.sin(path)});
  return {state,launch,flow,path,speed};
}

// Start at the same CG height as the corresponding deck flight, with the
// pilot already centred and the glider on the free-air glide slope.
export function lakeGlide(profile,hull,height) {
  const {state,launch}=glideStart(profile,0);
  const flight=createFlight(profile.trainer,hull,{weather:'calm',pilot:false,
    launch:{...launch,releaseMotion:{...state,height}}});
  flight.advanceTo(FLIGHT_LIMIT_SECONDS);
  return flight.result;
}

export function freeGlide(profile,offset=0,seconds=120,centre=true) {
  const {state:initial,flow,path,speed}=glideStart(profile,offset,centre);
  let state={...initial,height:150};
  function derivative(pose,t) {
    const loads=flow.loadsAt(pose,t);
    loads.groundFactor=1;
    return flow.rates(pose,t,0,0,loads);
  }
  const trace=[],dt=1/STEPS_PER_SECOND;
  for(let i=0;i<=seconds*STEPS_PER_SECOND;i++) {
    const t=i*dt;
    if(i%(STEPS_PER_SECOND/SAMPLES_PER_SECOND)===0) {
      const air=flow.loadsAt(state,t);
      trace.push([t,air.air.speed,state.height,state.w,state.q/rad,state.bank/rad,air.stallExcess/rad]);
      // Stop at first separation. Beyond that the small-disturbance
      // experiment says nothing about the stability of attached flow.
      if (air.stallExcess>=0) return {stallAt:t};
    }
    const mid=advanceState(state,derivative(state,t),dt/2,0);
    state=advanceState(state,derivative(mid,t+dt/2),dt,0);
  }
  const peak=rows=>Math.max(...rows.map(s=>Math.abs(s[1]-speed)));
  const end=trace.filter(([t])=>t>=seconds-10);
  const inside=([,v,,w,q])=>Math.abs(v-speed)<=.3 && Math.abs(w-speed*Math.sin(path))<=.2 && Math.abs(q)<=1;
  const settling=trace[trace.findLastIndex(s=>!inside(s))+1]?.[0]??null;
  return {peak:peak(trace),late:peak(end),settling,final:trace.at(-1)[1],
    lateQ:Math.max(...end.map(s=>Math.abs(s[4]))),
    lateSink:Math.max(...end.map(s=>Math.abs(s[3]-speed*Math.sin(path))))};
}
