import * as T from 'three';
import { createCrewMembers } from './crew-model.js';
import { poseRunner, reachHand, resetRunner } from './crew-motion.js';
import { deckHeight, deckRun } from './launch-deck.js';
import { wingRise, wingSection } from '../domain/trainer.js';
import { wingBendShape } from '../domain/wing-structure.js';

const slope=(deckHeight(deckRun)-1.15)/148;
const stations=[.54,1.9,3.28,4.76,6.35];
const sag=-.13;
const {sin,cos}=Math;

// Each clone keeps the original rig, with a different stride phase, stature
// and spacing. Let the carriers look between their grip and the gangway.
function teamOnRamp(crewModel,team) {
  const members=createCrewMembers(crewModel,team,10);
  members.forEach((member,i)=>{
    member.phase=(.43+i*.618)%1*2*Math.PI;
    member.scale*=1+.017*sin(i*2.62);
    member.root.scale.setScalar(member.scale);
  });
  return members;
}

function wingUnderside(qx,design,span) {
  const f=Math.abs(span)/(qx?13.06:design?design.span/2:12.55);
  const rise=design ? wingRise(design,span) : qx ? 0 : Math.max(0,Math.abs(span)-4.5)*.07;
  const skin=design ? .555+wingSection(design,f,.35,-Math.sqrt(.91)).dy : qx ? .08 : .529;
  return skin+rise+sag*wingBendShape(qx?'qx25':'ryukai',f);
}
export function transportPose(time) {
  // Local +X is the starboard wing. On the gangway +Z points to shore.
  const z=39-1.35*time;
  const floor=deckHeight(deckRun)-(z-20)*slope;
  return { z, floor, height:floor+1.21+.012*Math.sin(time*10), yaw:-Math.PI/2, pitch:Math.atan(slope) };
}

export function createTransport(facility,crewModel) {
  const group=new T.Group();
  const camera=new T.PerspectiveCamera(46,1,.12,56000);
  group.add(camera);
  facility.add(group);
  group.visible=false;
  const target=new T.Vector3();
  const teams=new Map();
  let previous=-1;
  return (current,time,aspect,render)=>{
    const dt=Math.max(0,time-previous);
    const start=time<previous || previous<0 || dt>.4;
    previous=time;
    const {z,floor,height:base,yaw,pitch}=transportPose(time);
    const {model,session}=current;
    const team=session.aircraftId==='qx25'?'qx25':'ryukai';
    const qx=team==='qx25';
    // The QX wing is mounted low on the pod, 45 cm below the Ryukai spar.
    const height=base+(qx ? .435 : 0);
    if (!teams.has(team)) teams.set(team,teamOnRamp(crewModel,team));
    const carriers=teams.get(team);
    const pilot=model.getObjectByName('pilot');
    const parent=model.parent;
    const visible=pilot.visible;
    pilot.visible=false;
    model.userData.poseMechanisms({t:1,wing:{leftTip:sag,rightTip:sag}});
    group.visible=true;
    group.add(model,...carriers.map(m=>m.root));
    model.position.set(0,height,z);
    model.rotation.set(pitch,yaw+.004*sin(time*2.34),.0035*sin(time*4.7),'XYZ');
    model.updateMatrix();
    const design=model.userData.trainer;
    const wingX=-(model.getObjectByName('main-wing')?.position.z ?? 0);
    const reach=design?Math.min(6,design.span*design.joint*.005+.32):6;
    carriers.forEach((member,i)=>{
      const side=i%2?1:-1;
      const row=Math.floor(i/2);
      const station=side*(row ? stations[row]*reach/6.35 : stations[0]);
      const sway=sin(time*2.1+member.phase);
      const stagger=.047*sin(time*2.9+member.phase)+.029*side;
      const x=(row===0 ? -1.17 : wingX+(row%2 ? .43 : -.62))+.018*sway;
      const root=member.root;
      root.position.set(x,floor-slope*(station+stagger),z+station+stagger);
      const inward=row===0?-1:row%2?1:-1;
      root.rotation.y=(row===0?-Math.PI/2+.79*side:inward*.53)+.075*sway;
      if(start) resetRunner(member);
      for (const arm of member.arms) {
        // Grips are fixed on the aircraft. Walk and shift the shoulders
        // relative to them, rather than translating the hands with the feet.
        const along=station-.14+arm.sign*.08*inward;
        if (row===0) {
          arm.grip.set(side*(qx ? .18 : .115),.105,.91-arm.sign*.10);
        } else {
          const depth=inward>0?-.14:.33;
          arm.grip.set(along,wingUnderside(qx,design,along)-.061,depth-wingX-arm.sign*.135);
        }
        arm.grip.applyMatrix4(model.matrix).sub(root.position)
          .applyAxisAngle(T.Object3D.DEFAULT_UP,-root.rotation.y).divideScalar(member.scale);
      }
      const speed=1.35-.047*2.9*cos(time*2.9+member.phase);
      poseRunner(member,speed,dt,'Catch',.45+.1*sway,.12,
        -slope*cos(root.rotation.y),slope*sin(root.rotation.y),1);
      const glance=.5+.5*sin(time*1.75+member.phase);
      member.head.rotation.y+=inward*(.48*glance-.37);
      member.head.rotation.x+=.22*glance-.065-.52*member.torso.rotation.x;
      for(const arm of member.arms) reachHand(arm,member.torso,target.copy(arm.grip),true,1);
    });
    const t=T.MathUtils.smoothstep(time,0,6.5);
    camera.aspect=aspect;
    camera.fov=aspect<1?60:44;
    camera.updateProjectionMatrix();
    camera.position.set(5.8+9*t,floor+3.3+5.2*t,z+7+7*t);
    group.updateWorldMatrix(true,true);
    camera.lookAt(facility.localToWorld(target.set(0,floor+1.35,z-2.2)));
    try { render(camera,model); } finally {
      group.visible=false;
      group.remove(...carriers.map(m=>m.root));
      parent.add(model);
      pilot.visible=visible;
      model.position.set(0,0,0);
      model.rotation.set(0,0,0);
      model.userData.poseMechanisms(session.onDeck);
    }
  };
}
