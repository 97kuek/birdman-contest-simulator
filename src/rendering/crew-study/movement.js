import * as T from 'three';

function target(g,name){
  const delta=new T.BufferAttribute(new Float32Array(3*g.attributes.position.count),3);
  delta.name=name;
  (g.morphAttributes.position??=[]).push(delta);
  g.morphTargetsRelative=true;
  return delta;
}

// All deltas refer to the head after its jaw scale and pivot offset.
export function faceTargets(head,ranges,mouth,lip,jaw) {
  const blink=target(head,'Blink'),p=head.attributes.position;
  const gaze=target(head,'Gaze'),smile=target(head,'Smile'),call=target(head,'Call');
  for(const [start,iris,lid,end,brow] of ranges){
    for(let i=start;i<lid;i++){
      blink.setXYZ(i,0,-.052-p.getY(i),.029);
      if(i>=iris)gaze.setXYZ(i,.005,0,.002*Math.sign(p.getX(i)));
      smile.setY(i,.16*Math.max(0,-.048-p.getY(i)));
    }
    // Eight longitudinal segments, six sides plus the seam of the lash.
    // Rebuild its circular section on the cheek rather than flattening it.
    for(let i=lid;i<end;i++){
      const u=Math.floor((i-lid)/7)/4-1;
      const a=((i-lid)%7)*Math.PI/3;
      const x=p.getX(i)/jaw;
      const y=-.055+.005*(1-u*u)+.0026*Math.sin(a);
      const z=.008+.98*(-.145+3.8*x*x)+.0026*Math.cos(a);
      blink.setXYZ(i,0,y-p.getY(i),z-p.getZ(i));
      smile.setY(i,.002*(1-u*u));
    }
    for(let i=end;i<brow;i++){
      const u=T.MathUtils.clamp((Math.abs(p.getX(i))/jaw-.031)/.047,0,1);
      smile.setY(i,.002+.005*Math.sin(Math.PI*u)-.002*u);
      call.setY(i,.01*(1-u)+.002);
    }
  }
  for(let i=0;i<mouth;i++){
    if(p.getZ(i)>-.065)continue;
    const cheek=Math.exp(-(((Math.abs(p.getX(i))-.071)/.038)**2+((p.getY(i)+.092)/.022)**2));
    smile.setXYZ(i,0,.004*cheek,-.0025*cheek);
    call.setY(i,-.005*T.MathUtils.smoothstep(-p.getY(i),.112,.158));
  }
  for(const [delta,offsets] of [[smile,lip.smile],[call,lip.call]]){
    for(let i=0;i<offsets.length;i+=3){
      delta.setXYZ(mouth+i/3,jaw*offsets[i],.93*offsets[i+1],.98*offsets[i+2]);
    }
  }
}

export function expression(head,look,mood,blink,call=0) {
  const weights=head.morphTargetInfluences;
  if(!weights)return;
  if(blink!=null)weights[0]=blink;
  weights[1]=look*(1-weights[0]);
  weights[2]=mood;
  if(weights.length>3)weights[3]=Math.max(call,.14*Math.max(0,mood));
}

export function crewMotion({head,torso},slot) {
  let elapsed=slot*.751;
  const period=2.9+.29*(slot%5);
  return (dt,overhead)=>{
    elapsed+=dt;
    const phase=elapsed%period;
    head.morphTargetInfluences[0]=1-T.MathUtils.smoothstep(Math.abs(phase-.95),.013,.098);
    const face=head.morphTargetInfluences;
    if(face.length>4)face[4]=.36*Math.sin(elapsed*9.2)+.19*Math.sin(elapsed*18.4-.7)+.23*overhead;
    torso.morphTargetInfluences[0]=overhead;
  };
}

// Deck time advances while launch time stays at zero. Keep the wrists and
// planted soles exactly on the launch rig, and restore the pose before GO.
export function waitingFaces(members) {
  const saved = members.map(() => ({ angles:new T.Euler(), weights:[] }));
  const { smoothstep } = T.MathUtils;
  let active = false;
  return seconds => {
    if (seconds == null && !active) return;
    for (let i=0; i<members.length; i++) {
      const { head, torso, phase, side } = members[i];
      const face = head.morphTargetInfluences, shirt = torso.morphTargetInfluences;
      const state = saved[i];
      if (!active) {
        state.angles.copy(head.rotation);
        if (face) state.weights = face.slice();
        state.breath = shirt?.[3];
      }
      head.rotation.copy(state.angles);
      if (seconds == null) {
        if (face) for (let j=0; j<face.length; j++) face[j] = state.weights[j];
        if (state.breath != null) shirt[3] = state.breath;
        continue;
      }
      // The centre runner checks each wing in turn. Eyes move first, then
      // the wing runner answers with a nod while holding the aircraft.
      const t = seconds % 8.4;
      const wing = t < 4.2 ? -1 : 1;
      const beat = t % 4.2 - (side ? .36 : 0);
      const check = !side || side === wing;
      const eyes = check ? smoothstep(beat,.36,.55)*(1-smoothstep(beat,1.9,2.24)) : 0;
      const look = check ? smoothstep(beat,.49,.98)*(1-smoothstep(beat,2.03,2.7)) : 0;
      const nod = check ? Math.sin(Math.PI*smoothstep(beat,1.05,1.66))**2 : 0;
      const toward = side ? -side : wing;
      const breath = Math.sin(seconds*(2.1+.16*side)+phase);
      head.rotation.y -= toward*(side ? .48 : .62)*look;
      head.rotation.x += .027*breath + .067*look - (side ? .21 : .08)*nod;
      head.rotation.z += toward*.057*look;
      const blink = 1-smoothstep(Math.abs((seconds+phase)%(3.3+.22*side)-.83),.017,.104);
      expression(head,toward*.85*eyes,.49*look-.14,blink,side ? .27*nod : .15*look);
      if (face?.length>4) face[4] = .25*Math.sin(8*seconds+phase)+.35*nod;
      if (state.breath != null) shirt[3] = .41+.31*breath;
    }
    active = seconds != null;
  };
}
