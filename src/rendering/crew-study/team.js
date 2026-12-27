import { isPowered } from '../../domain/aircraft-kind.js';
import * as T from 'three';
import { crewMotion, expression } from './movement.js';
import { identity, outfit } from './sport.js';

import { crewFinish as finish, crewMaterial, surface, moisture } from './surface.js';
export function setRain(active){moisture.value=active?1:0;}
export const roles=['胴体・左','胴体・右','左翼・内側','右翼・内側','左翼・中央','右翼・中央','左翼・外側','右翼・外側','左翼端','右翼端','パイロット','追走艇'];

// The two inner carriers and one fuselage runner also make the launch run.
// Preserve the original scale and arm lengths used by the hand solver.
export function dressTeam(members,team) {
  const stations=members.length===3?[2,0,3]:null;
  for(const [i,member] of members.entries()) {
    const slot=stations?.[i]??i;
    dressMember(member,slot,team,!stations);
  }
}

export function dressMember(member,slot,team,transport=false) {
    const kit=outfit(slot,slot===11?'ryukai':team);
    member.root.userData.crewSlot=slot;
    // The larger hair silhouettes need room under the wing. Keep the
    // original wrist targets, shorten the upward stretch for tall runners.
    if(transport && slot>=2 && slot<10)member.overheadStretch=slot>=8 ? -.04 : member.scale>1.008 ? -.018 : .035;
    if(slot>=2 && slot<10)member.head.scale.setScalar(.93);
    member.root.traverse(p=>{
      if(!p.isMesh)return;
      p.geometry=kit.get(p.name);
      p.material=finish;
      p.updateMorphTargets();
    });
    member.animateKit=crewMotion(member,slot);
}

// Prepare one carrier at a time during aircraft selection. If the pilot
// launches immediately, outfit() synchronously fills only the missing slots.
let pendingTeam;
export function warmCrew(team){
  pendingTeam=team;
  const schedule=globalThis.requestIdleCallback??(cb=>setTimeout(cb,32));
  const slots=[1,4,5,6,7,8,9];
  function next(){
    if(team!==pendingTeam)return;
    outfit(slots.shift(),team);
    if(slots.length)schedule(next);
  }
  schedule(next);
}

function replaceHead(parent,slot,team,x,y,z,scale,geometry) {
  const head=new T.Mesh(geometry??outfit(slot,team).get('Head'),finish);
  head.name='sport-head';
  head.castShadow=head.receiveShadow=true;
  head.position.set(x,y,z);
  head.scale.setScalar(scale);
  parent.add(head);
  return head;
}

export function dressPilot(model,team,kit) {
  const pilot=model.getObjectByName('pilot');
  const torso=pilot.getObjectByName('pilot-eye').parent;
  if(torso.getObjectByName('sport-head'))return;
  const {skin,sea,deep}=kit??identity(10,team);
  const seated=isPowered(team),qx=team==='qx25';
  for(const node of torso.children){
    if(!node.isMesh)continue;
    const g=node.geometry;
    if (!g.boundingBox)g.computeBoundingBox();
    const {min,max}=g.boundingBox;
    // The prone model contains multiple primitives with identical names.
    // Leave the neck, straps and the independent pilot-eye transform intact.
    if(seated ? ['component','seated-pilot-helmet'].includes(node.name)
      : max.z < (qx?-.54:-.61) && !node.name.endsWith('skin'))node.visible=false;
    if(!qx&&!seated&&min.z<-.79 && max.z>-.15 && max.y>.38)node.visible=false;
  }
  pilot.traverse(node=>{
    if(!node.isMesh || !node.visible)return;
    const type=node.material.name;
    const shade=type==='skin'?skin:/^(suit|jersey)$/.test(type)?sea:
      /^(pants|shorts)$/.test(type)||['thigh','calf'].includes(node.name)?deep:null;
    if(!shade)return;
    node.material=crewMaterial(type==='skin'?surface.skin:surface.knit);
    if (seated && node.isSkinnedMesh && node.geometry.attributes.color) node.material.vertexColors=true;
    node.material.name=type;
    node.material.color.set(shade);
  });
  if(seated)replaceHead(torso,10,team,.028,.781,.168,.72,kit?.head);
  else if(qx)replaceHead(torso,10,team,0,.145,-.674,.68,kit?.head);
  else replaceHead(torso,10,team,0,.322,-.726,.68,kit?.head);
}

export function dressHelmsman(boat,kit) {
  const actor=boat.getObjectByName('Helmsman');
  if(!actor?.isSkinnedMesh)return;
  const mesh=actor.geometry=actor.geometry.clone(), pos=mesh.attributes.position;
  const keep=[];
  for(let i=0;i<(mesh.index?.count??pos.count);i+=3) {
    const tri=[0,1,2].map(j=>mesh.index?.getX(i+j)??(i+j));
    if(tri.some(v=>pos.getY(v)<1.197))keep.push(...tri);
  }
  mesh.setIndex(keep);
  const joint=actor.skeleton.bones[1];
  for(const part of joint.children)part.visible=false;
  return replaceHead(joint,11,'ryukai',0,.143,0,.84,kit?.head);
}

// Only the face moves. In particular the eye used by the cockpit camera
// must not move when the pilot acknowledges a wing or checks the bank.
export function watchCourse(pilot,driver,time,bank,wing) {
  const {smoothstep,clamp}=T.MathUtils;
  const side=wing==='left' ? -1 : wing==='right' ? 1 : 0;
  const eye=clamp(bank*2.5,-.8,.8);
  if(pilot)expression(pilot,side||eye,side?.43:-.16,1-smoothstep(Math.abs(time%3.28-1.1),.02,.102));
  if(driver)expression(driver,.61*Math.sin(time*.84),.21,1-smoothstep(Math.abs(time%4.14-2.3),.01,.106));
}
