import {Float32BufferAttribute} from 'three';
import * as current from '../team.js';
import {crewMotion} from '../movement.js';
import {phone} from '../../phone-profile.js';
import {profile,stature} from './profiles.js';
import {portrait} from './portrait.js';
import {athlete} from './athlete.js';
import {color} from './mesh.js';

// Select detail per shot. No mesh generation, distance checks or swaps mid-run.
// The same three runners appear in the workshop and at the edge of the ramp.
const launchSlots=[2,0,3];
export function squad(base,mobile=phone){
  const heads=new Map(),kits=new Map();
  function head(slot,id,far){
    const key=id+':'+slot+':'+far;
    if(!heads.has(key))heads.set(key,portrait(base,profile(slot,id),far));
    return heads.get(key);
  }
  function uniform(slot,id,far){
    const key=id+':'+slot+':'+far;
    // Slot 4 answers the pilot in the opening close-up. Keep the detailed
    // eyelids and hair while its body still uses the single wide batch.
    if(!kits.has(key))kits.set(key,athlete(base,profile(slot,id),far,head(slot,id,far && slot!==4)));
    return kits.get(key);
  }
  function fit(member,slot,id,far=false){
    uniform(slot,id,far)(member);
    member.animateKit=crewMotion(member,slot);
    return member;
  }
  function wide(slot){
    return slot!==10 && (mobile || !launchSlots.includes(slot));
  }
  function dressTeam(members,id='ryukai'){
    const launch=members.length===3;
    members.forEach((member,i)=>{
      const slot=launch?launchSlots[i]:i;
      if(!launch){
        member.scale=stature[slot];
        member.root.scale.setScalar(member.scale);
      }
      fit(member,slot,id,!launch && wide(slot));
      if(!launch && slot>=2 && slot<10)
        member.overheadStretch=slot>=8?-.05:member.scale>1.008?-.028:.014;
    });
  }
  let warming=0;
  function warmCrew(id){
    const ticket=++warming;
    const queue=[10,2,3,0,1,4,5,6,7,8,9];
    const schedule=globalThis.requestIdleCallback??(fn=>setTimeout(fn,32));
    function next(){
      if(ticket!==warming)return;
      const slot=queue.shift();
      uniform(slot,id,wide(slot));
      if(queue.length)schedule(next);
    }
    schedule(next);
  }
  function dressPilot(model,id){
    const person=profile(10,id);
    const pilot=model.getObjectByName('pilot');
    if(pilot.getObjectByName('sport-head'))return;
    current.dressPilot(model,id,{...person,deep:person.navy,head:head(10,id,false)});
    // Same team kit on a prone harness or a seated rider. Keep the rig and grips.
    const chest=pilot.getObjectByName('pilot-eye').parent;
    pilot.traverse(node=>{
      if(!node.isMesh||!['suit','jersey'].includes(node.material.name))return;
      const seated=node.material.name==='jersey';
      const mesh=node.geometry=node.geometry.clone(),p=mesh.attributes.position;
      const colors=new Float32Array(3*p.count);
      const dark=color(person.navy),light=color('#fffdf3'),stripe=color(person.mint),sea=color(person.sea);
      const torso=seated ? node.name==='seated-pilot-jersey' : node.parent===chest;
      for(let i=0;i<p.count;i++){
        const x=Math.abs(p.getX(i)),z=p.getZ(i);
        const s=seated ? (torso ? p.getY(i)-.43+.28*x : -p.getY(i)-.07) :
          torso ? -z-(id==='qx25'?.32:.38)+.55*x : -p.getY(i)-.14;
        const c=s>.032?light:s>.014?stripe:torso&&x>.136?dark:sea;
        c.toArray(colors,3*i);
      }
      mesh.setAttribute('color',new Float32BufferAttribute(colors,3));
      node.material.vertexColors=true;
      node.material.color.set(0xffffff);
    });
  }
  function dressHelmsman(boat){
    const person=profile(11);
    const face=current.dressHelmsman(boat,{head:head(11,'ryukai',true)});
    if(!face)return;
    const {position:p,color:c}=boat.getObjectByName('Helmsman').geometry.attributes;
    const skin=color(person.skin),sea=color(person.sea),navy=color(person.navy);
    for(let i=0;i<p.count;i++){
      const r=c.getX(i),g=c.getY(i),y=p.getY(i);
      const paint=r>.42&&r<.51&&g<.28?skin:r<.07&&g>.08?sea:r<.04&&y<.65?navy:null;
      if(paint)c.setXYZ(i,paint.r,paint.g,paint.b);
    }
    return face;
  }
  return {...current,fit,dressTeam,dressPilot,dressHelmsman,warmCrew};
}
