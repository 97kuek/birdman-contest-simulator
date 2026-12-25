import * as T from 'three';
import { createCrewMembers } from './crew-model.js';
import { poseRunner, reachHand, resetRunner } from './crew-motion.js';
import { deckHeight, deckRun } from './launch-deck.js';
import { wingRise } from '../domain/trainer.js';

const slope=(deckHeight(deckRun)-1.15)/148;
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
    const {z,floor,height,yaw,pitch}=transportPose(time);
    const {model,session}=current;
    const team=session.aircraftId==='qx25'?'qx25':'ryukai';
    if (!teams.has(team)) teams.set(team,createCrewMembers(crewModel,team,10));
    const carriers=teams.get(team);
    const pilot=model.getObjectByName('pilot');
    const parent=model.parent;
    const visible=pilot.visible;
    pilot.visible=false;
    model.userData.poseMechanisms({t:1,wing:{leftTip:-.13,rightTip:-.13}});
    group.visible=true;
    group.add(model,...carriers.map(m=>m.root));
    model.position.set(0,height,z);
    model.rotation.set(pitch,yaw,0,'XYZ');
    const design=model.userData.trainer;
    const reach=design?Math.min(6,design.span*design.joint*.005+.32):6;
    carriers.forEach((member,i)=>{
      const side=i%2?1:-1;
      const row=Math.floor(i/2);
      const station=side*[.54,1.9,3.28,4.76,6.35][row]*reach/6.35;
      const x=row===0?-1.17:row%2?.49:-.66;
      const root=member.root;
      root.position.set(x,floor-slope*station,z+station);
      root.rotation.y=row===0 ? -.5 : x>0 ? .46 : -.46;
      if(start) resetRunner(member);
      const rise=design?wingRise(design,station):Math.max(0,Math.abs(station)-4.5)*.07;
      for (const arm of member.arms) {
        const dx=(row===0?-1.06:x>0?.21:-.38)-x;
        arm.grip.set(dx+arm.sign*.12,height-floor+(row===0?.29:.49+rise),-.23)
          .applyAxisAngle(T.Object3D.DEFAULT_UP,-root.rotation.y).divideScalar(member.scale);
      }
      poseRunner(member,1.35,dt,'Catch',.45,.12,-slope,0,1);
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
