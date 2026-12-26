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
