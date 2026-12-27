import { Group, Mesh, MeshStandardMaterial, CylinderGeometry, TorusGeometry, Vector3 } from 'three';
import { timeTrial, trialById } from '../domain/time-trial.js';
import { paintedParts } from './painted-parts.js';

const blue=0x0081dc, navy=0x063458, orange=0xff640e, white=0xfffdf3;

// One vertex-painted mesh per mark, including the mooring eyes and pennant.
function buildMark(turn, side) {
  const {paint,box,oval,finish}=paintedParts();
  const color=turn?orange:blue;
  const drum=(top,bottom,y,h,tint)=>paint(new CylinderGeometry(top,bottom,h,24),tint,0,y,0);
  drum(1.45,1.25,.18,.82,navy);
  drum(1.17,1.46,.81,.48,color);
  drum(.49,1.14,1.13,.23,white);
  paint(new TorusGeometry(1.41,.16,7,28).rotateX(Math.PI/2),white,0,.48,0);
  for(const s of [-1,1])paint(new TorusGeometry(.12,.039,6,12),navy,s*.83,1.26,0);
  if(turn) {
    for(let i=0;i<5;i++)drum(.78-.06*i,.84-.06*i,2.15+1.8*i,1.81,i%2?white:orange);
    drum(.62,.62,10.31,.32,navy);
    oval(orange,0,11.05,0,1,1,1,18);
  } else {
    drum(.09,.16,5.46,8.52,white);
    drum(.35,.45,1.68,.87,navy);
    drum(.27,.27,4.72,5.2,blue);
    for(let i=0;i<3;i++)drum(.28,.28,4.3+i*.52,.23,white);
    oval(blue,0,9.8,0,.2,.2,.2);
  }
  const height=turn?9.2:9.6;
  for(let i=0;i<8;i++) {
    const y=height-.38*i;
    const w=(turn?2.9:4.5)-.04*i;
    box(i===7?navy:color,side*w/2,y,0,w,.385,.08);
    for(let j=0;j<3;j++)if((i+j)%2===0)box(white,side*(w-.2-j*.4),y,0,.405,.385,.1);
  }
  return finish();
}

export function createTrialBuoys() {
  const group=new Group();
  const material=new MeshStandardMaterial({vertexColors:true,roughness:.59,emissive:0x15222b});
  const {line,halfWidth,buoy}=timeTrial;
  for(const x of [-halfWidth,halfWidth,0]){
    const body=new Mesh(buildMark(!x,Math.sign(x)||1),material);
    body.position.set(x,0,x?-line:-buoy);
    group.add(body);
  }
  const anchor=new Vector3();
  return {group,update(leg,t,reduced,id){
    const course=trialById(id);
    group.visible=leg!=null && !!course;
    if (!group.visible) return;
    for(const b of group.children) {
      b.position.z=b.position.x ? -course.line : -course.buoy;
      const phase=t*1.7+b.position.x;
      b.position.y=reduced?0:.07*Math.sin(phase);
      b.rotation.z=reduced?0:.018*Math.sin(phase+.5);
    }
  },project(camera,pins,leg,cockpit=false) {
    // Project in the same lake coordinates as the timing planes, even after
    // changing the launch heading or orbiting the camera. No layout reads.
    if(!group.visible || pins.hidden)return;
    camera.updateMatrixWorld();
    const pin=pins.children[0];
    pin.hidden=leg!==1;
    if(pin.hidden)return;
    group.children[2].localToWorld(anchor.set(0,13,0)).project(camera);
    pin.hidden=anchor.z>1 || anchor.z< -1 || Math.abs(anchor.y)>.87;
    if(pin.hidden)return;
    const edge=Math.abs(anchor.x)>.86;
    // Keep the turn colour visible when the centre strut masks the pole.
    const covered=cockpit && Math.abs(anchor.x)*camera.aspect<.135;
    if (pin.toggleAttribute && pin.hasAttribute('data-covered')!==covered)
      pin.toggleAttribute('data-covered',covered);
    const direction=edge?(anchor.x<0?'left':'right'):'';
    if(pin.dataset.edge!==direction)pin.dataset.edge=direction;
    pin.style.left=(50+Math.min(43,Math.max(-43,anchor.x*50))).toFixed(2)+'%';
    pin.style.top=(50-anchor.y*50).toFixed(2)+'%';
  }};
}
