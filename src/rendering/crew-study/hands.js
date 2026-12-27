import { BufferGeometry, Float32BufferAttribute, MathUtils, Quaternion, Euler } from 'three';
import { poseTarget } from './deformation.js';

// The wrist is the IK anchor. Fingers extend down local -Z, with the palm
// facing -Y. Each profile is swept over three phalanges in millimetres.
// Thumb opposition has its own arc across the palm, not a mirrored pinky.
const lengths=[69,75,70,55,54], radii=[10.2,10.6,9.9,8.7,13.2];
const names=['Index','Middle','Ring','Little','Thumb'];
const sections=[0,.18,.34,.41,.47,.57,.66,.72,.78,.86,.94,.987,1];
const girth=[1.1,1.03,.94,1,.94,.9,.84,.89,.83,.81,.71,.4,.04];
const sides=8, size=sections.length*sides;

function digit(out,k,side,curl,spread){
  const thumb=k===4;
  let x=side*[-30,-10,10,29,-28][k], y=thumb?-6:0, z=-[48,51,49,43,18][k];
  // Opening the palm draws the thumb back into the plane of the fingers.
  const angle=(u)=>thumb ? .22+.68*curl+.16*u-.29*spread :
    .045+.05*k+( .66+.06*k+1.12*MathUtils.smoothstep(u,.32,.5)+.85*MathUtils.smoothstep(u,.63,.79))*curl;
  const yaw=(u)=>side*(thumb ? -1.04-.28*spread+.98*u+(1.12+1.04*u)*curl :
    (k-1.4)*(.036+.19*spread-.069*curl));
  for(let j=0;j<sections.length;j++){
    const u=sections[j], prev=sections[j-1]??0, mid=(prev+u)/2;
    const step=(u-prev)*lengths[k], dx=yaw(mid),dy=angle(mid);
    x+=step*Math.sin(dx)*Math.cos(dy);
    y-=step*Math.sin(dy);
    z-=step*Math.cos(dx)*Math.cos(dy);
    const a=angle(u),b=yaw(u);
    for(let n=0;n<sides;n++){
      const theta=n*Math.PI*2/sides, r=girth[j]*radii[k];
      const h=r*Math.cos(theta), v=r*Math.sin(theta)*.94;
      out.push((x+h*Math.cos(b)+v*Math.sin(a)*Math.sin(b))*.001,
        (y+v*Math.cos(a))*.001,(z+h*Math.sin(b)-v*Math.sin(a)*Math.cos(b))*.001);
    }
  }
}

export function fingers(side){
  const positions=[],indices=[],shade=[];
  for(let k=0;k<5;k++){
    digit(positions,k,side,0,0);
    for(let j=0;j<sections.length;j++)for(let n=0;n<sides;n++){
      const a=k*size+j*sides+n,b=a-n+(n+1)%sides;
      if(j)indices.push(a-sides,a,b-sides,b-sides,a,b);
      const seam=j===4||j===8;
      shade.push(j<2?.82:seam?.89:j>=9&&n===2?1.13:1);
    }
  }
  const g=new BufferGeometry().setIndex(indices);
  g.setAttribute('position',new Float32BufferAttribute(positions,3));
  g.setAttribute('shade',new Float32BufferAttribute(shade,1));
  g.computeVertexNormals();
  return g;
}

// All five fingers share one draw with the palm. A half-curl inbetween
// keeps the fingertips from taking a shortcut through a closed fist.
export function fingerTargets(g,side){
  const start=g.attributes.position.count-5*size;
  for(const [name,curl,spread] of [['Fan',0,1],['Cup',.48,0],...names.map(n=>[n,1,0])]){
    const positions=[];
    const only=names.indexOf(name);
    for(let k=0;k<5;k++)digit(positions,k,side,curl,spread);
    poseTarget(g,name,(out,i)=>{
      const j=i-start;
      if(j<0 || (only>=0 && Math.floor(j/size)!==only))return;
      out.setXYZ(i,positions[j*3],positions[j*3+1],positions[j*3+2]);
    });
  }
}

const {clamp}=MathUtils;
export function grasp(arm,pressure,fan=0,point=0,trail=0){
  const w=arm.end.morphTargetInfluences;
  if(!w)return;
  const curl=clamp(pressure,0,1);
  const cup=Math.min(curl/.48,(1-curl)/.52)*(1-point);
  w[0]=clamp(fan,0,1)*(1-curl);
  w[1]=cup;
  for(let k=0;k<5;k++){
    const lag=[-.08,-.03,.045,.09,-.13][k];
    const load=clamp(curl+lag*trail,0,1)*(k===0?1-point:1);
    w[k+2]=clamp(load-.48*cup,0,1-cup);
  }
}

const orientation=new Quaternion(),angles=new Euler();
export function turnPalm(arm,amount,pitch,yaw=0,roll=0){
  angles.set(pitch,yaw,roll,'YZX');
  arm.end.quaternion.slerp(orientation.setFromEuler(angles),amount);
}
