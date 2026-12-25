import { clamp } from './simulation.js';
import { GRAVITY } from './units.js';

// Stride-averaged horizontal GRF envelope. Intercepts from the medium-level
// soccer reference group in PMC8201263, table 1. No aircraft mass in F0.
// Grip, friction, ramp-up and runner parameters are scenarios, not TORICA data.
export const runnerDefaults=Object.freeze({
  mass:65, forcePerKg:6.73, unloadedSpeed:8.89, startTime:.65,
  shoeFriction:.75, wingFriction:.65, handLimit:251, dragArea:.5,
});

export function legForce(mass,speed,time,effort,runner=runnerDefaults) {
  const f=clamp(time/runner.startTime,0,1);
  return mass*runner.forcePerKg*Math.max(0,1-speed/runner.unloadedSpeed)*f*f*(3-2*f)*effort;
}

// The wing holders press up on the skin. Only the available grip transmits
// shear. The rear pusher can brace directly against the pod. All forces are
// resolved along the sloping deck. The runner must accelerate with the craft.
export function handContact(runner,wing,load,lift,legs,drag,sin,cos) {
  const weight=runner.mass*GRAVITY+lift;
  const ground=Math.min(legs,runner.shoeFriction*weight*cos);
  const limit=wing ? Math.min(runner.handLimit*load,runner.wingFriction*lift/(cos+runner.wingFriction*sin))
    : runner.handLimit*load;
  return {limit,load,available:ground+weight*sin-drag,mass:runner.mass};
}

// Solve M*a = M*free + sum min(grip_i,load_i * max(F_i - m_i*a,0)).
// Pilot mass is already in M. Releasing a grip removes the runner's inertia.
export function sharedAcceleration(mass,free,hands) {
  let lo=free,hi=free;
  for(const h of hands) hi+=h.limit/mass;
  for(let i=0;i<28 && hi>lo;i++) {
    const a=(lo+hi)/2;
    let excess=mass*(free-a);
    for(const h of hands) excess+=clamp(h.load*(h.available-h.mass*a),0,h.limit);
    if(excess>0) lo=a;
    else hi=a;
  }
  const a=(lo+hi)/2;
  return hands.map(h=>clamp(h.load*(h.available-h.mass*a),0,h.limit));
}
