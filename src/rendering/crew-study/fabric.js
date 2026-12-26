import { MathUtils } from 'three';
import { poseTarget } from './deformation.js';
import { surface } from './surface.js';

const {smoothstep,clamp}=MathUtils;
const bell=x=>Math.exp(-x*x);
const fold=q=>.78*bell(q-1.26)-bell(q);

// Use material boundaries, not height alone: the waistband, neck and bare
// arms must stay put. Bind the stitched panels and piping to the same field.
export function tailor(kit){
  const body=kit.get('Torso');
  const jersey=(i,y)=>y>.005 && y<.458 && (y<.307 || Math.abs(body.attributes.position.getX(i))<.128) && Math.abs(body.attributes.finishData.getZ(i)-surface.knit)<.5;
  function lift(name,side){
    poseTarget(body,name,(p,i,x,y,z)=>{
      if(!jersey(i,y))return;
      const flank=smoothstep(Math.abs(x),.014,.175);
      const load=(side?smoothstep(side*x,-.09,.135):1)*(.22+.78*flank)*(1-smoothstep(y,.24,.453));
      const rise=load*(.023+.016*Math.sin(8*y));
      const tension=load*(-.043+.042*fold((y-.21-.53*Math.abs(x))/.021));
      p.setXYZ(i,x*(1+tension),y+rise,z*(1+tension));
    });
  }
  lift('Overhead',0);
  lift('Left',-1);
  lift('Right',1);
  poseTarget(body,'Inhale',(p,i,x,y,z)=>{
    if(!jersey(i,y))return;
    const chest=smoothstep(y,.12,.31)*(1-smoothstep(y,.36,.455));
    p.setXYZ(i,x*(1+.019*chest),y+.004*chest,z*(1+chest*(z<0?.068:.021)));
  });
  poseTarget(body,'Bias',(p,i,x,y,z)=>{
    if(!jersey(i,y))return;
    const slack=1-smoothstep(y,.085,.35);
    const ripple=.043*fold((y-.125+.42*x)/.019)*smoothstep(y,.03,.085);
    p.setXYZ(i,x+.072*z*slack,y+slack*x*.044,z+slack*(ripple*z-.072*x));
  });
  for(const prefix of ['L_','R_']){
    const side=prefix==='L_'?-1:1;
    for(const arm of [true,false]){
      const item=kit.get(prefix+(arm?'ArmUpper':'LegUpper'));
      poseTarget(item,'Gather',(p,i,x,y,z)=>{
        if(Math.abs(item.attributes.finishData.getZ(i)-surface.knit)>.5)return;
        const attach=item.attributes.skinWeight?.getY(i)??1;
        const cuff=attach*smoothstep(-y,.015,arm?.155:.248);
        const inside=clamp(.5-3.9*(arm?x*side:z),0,1);
        const seam=arm?y+.075+.38*z:y+.159-.33*x*side;
        const gather=attach*.065*fold(seam/.014)*inside*smoothstep(-y,.015,.06);
        const lift=cuff*(.007+.016*inside);
        p.setXYZ(i,x*(1+gather),y+lift,z*(1+gather));
      });
    }
  }
}

// Drive tension from the solved shoulder and elbow, not from the clip name.
// All secondary motion is a function of shot time, including replay seeks.
function pull(arm){
  const {upper,lower,end,length,lowerLength}=arm;
  const lift=smoothstep((end.position.y-upper.position.y)/(length+lowerLength),-.42,.77);
  const bend=1-smoothstep(upper.position.distanceTo(end.position)/(length+lowerLength),.42,.98);
  upper.morphTargetInfluences[0]=.67*lift+.33*bend;
  return lift;
}

export function drape(actor,t,effort=0,breath=0){
  const {torso,arms,legs,phase}=actor;
  const w=torso.morphTargetInfluences;
  if(!w || w.length<5)return;
  const left=pull(arms[0]),right=pull(arms[1]);
  w[0]=Math.min(left,right);
  w[1]=left-w[0];
  w[2]=right-w[0];
  w[3]=clamp(.29+.24*Math.sin(3.45*t+phase)+breath,0,1);
  w[4]=clamp(1.44*torso.rotation.y+.38*(left-right)+effort*.33*Math.sin(t*9+phase),-1,1);
  for(const {upper,lower,length} of legs){
    upper.morphTargetInfluences[0]=smoothstep((upper.position.z-lower.position.z)/length,-.22,.84);
  }
}
