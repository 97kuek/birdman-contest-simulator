import { inspectionTools } from './tools.js';
import { grasp, turnPalm } from '../crew-study/hands.js';
import { drape } from '../crew-study/fabric.js';
import * as T from 'three';
import { copyMember } from '../crew-model.js';
import { poseRunner, reachHand, resetRunner } from '../crew-motion.js';
import { expression } from '../crew-study/movement.js';
import { adjustmentTeam } from './adjustment.js';

const {smoothstep}=T.MathUtils;
const hand=new T.Vector3();
const spots=[[-2.79,-1.22],[4.06,-1.6],[-6.6,-1.58]];
function team(crew) {
  const group=new T.Group();
  const actors=[crew.members[0],crew.members[2],crew.members[1]].map(copyMember);
  for(const actor of actors) {
    actor.root.visible=true;
    actor.root.getObjectByName('翼の保持索')?.removeFromParent();
    actor.root.rotation.set(0,0,0);
    if(actor.torso.morphTargetInfluences)actor.torso.morphTargetInfluences[0]=0;
    group.add(actor.root);
  }
  const {board,chest}=inspectionTools();
  actors[1].root.add(board);
  chest.position.set(spots[2][0],0,spots[2][1]-.58);
  group.add(chest);
  return {group,actors,board,chest};
}

function service(actor,t) {
  const {root,head,torso,arms}=actor;
  const reach=.5-.5*Math.cos(t*Math.PI*2/3);
  const check=smoothstep(t,2.2,3.05)*(1-smoothstep(t,3.44,4.38));
  root.position.set(spots[2][0],0,spots[2][1]);
  resetRunner(actor);
  poseRunner(actor,0,0,null,0,0,0,0,0,false,{
    shift:.084*(reach-.5),dip:.15-.12*check,lean:-.48+.34*check,twist:.18*reach,roll:-.04*reach
  });
  head.rotation.x-=.38-.42*check;
  head.rotation.y-=.68*check;
  expression(head,-.65*check,.16+.38*check,1-smoothstep(Math.abs(t-2.78),.01,.095),0);
  for (const arm of arms) {
    const s=arm.sign;
    hand.set(s*(.13+.09*reach),.805+(s>0?.22*check+.11*reach:0),-.468+.055*check);
    reachHand(arm,torso,hand,true);
    grasp(arm,s>0?.29+.47*reach:.13);
  }
  drape(actor,t,.06,.41*reach);
}

function inspect({actors,board},t,lowWing) {
  const sweep=.5-.5*Math.cos(t*Math.PI*2/3);
  const ask=smoothstep(t,1.7,2.42)*(1-smoothstep(t,3.18,3.84));
  const confirm=Math.sin(Math.PI*smoothstep(t,3.12,3.71))**2;
  const answer=Math.sin(Math.PI*smoothstep(t,3.78,4.42))**2;
  const glance=smoothstep(t,2.45,3.15)*(1-smoothstep(t,4.35,5.03));
  for(const [i,actor] of actors.entries()){
    if(i===2){service(actor,t);continue;}
    const {root,head,torso,arms}=actor;
    const look=i ? smoothstep(t,1.86,2.53)*(1-smoothstep(t,3.98,4.76)) : glance;
    const bend=(lowWing?.27:.105)+.055*sweep;
    const [x,z]=spots[i];
    root.position.set(x,0,z);
    root.rotation.y=i?1.08:-2.82;
    resetRunner(actor);
    poseRunner(actor,0,0,null,0,0,0,0,0,false,{
      shift:i?.04-.075*look:.053*(sweep-.5)+.038*look,
      dip:i?.02+.023*answer:bend*(1-.71*look)+.035*confirm,
      lean:i?-.13+.08*look:-.39+.26*look,twist:(i?.25:.33)*look,roll:.03*Math.sin(t*1.6+i),
    });
    head.rotation.x+=i?-.45+.48*look:.31-.24*look;
    head.rotation.y+=i?.25*look:.21*(sweep-.5)+.55*look;
    head.rotation.z-=.11*look;
    head.rotation.x-=i?.18*answer:.26*confirm;
    const blink=1-smoothstep(Math.abs(t-(i?2.03:2.72)),.015,.1);
    const secondBlink=1-smoothstep(Math.abs(t-(i?4.5:5.27)),.012,.09);
    expression(head,.6*look,.17+.71*look,Math.max(blink,secondBlink),i?.41*ask:.46*confirm);
    if(i){
      board.position.set(-.035,1.075+.054*look,-.354);
      board.rotation.x=-.92+.15*look;
      board.updateMatrix();
    }
    for(const arm of arms){
      const s=arm.sign;
      const signal=i ? ask : smoothstep(t,2.69,3.18)*(1-smoothstep(t,3.78,4.44));
      if(i){
        if(s<0)hand.set(-.118,-.064,0);
        else hand.set(.045+.047*Math.sin(t*Math.PI*8/3),.058-.083*sweep,.08+.055*look);
        hand.applyMatrix4(board.matrix);
        if(s>0)hand.lerp(arm.grip.set(.32,1.36,-.44),ask);
      }else if(s<0)hand.set(-.32+.22*sweep,(lowWing?.85:1.19)-.19*look,-.57+.18*look);
      else {
        hand.set(.21,.71-bend*.36,-.21);
        hand.lerp(arm.grip.set(.35,1.41+.08*confirm,-.36),signal);
      }
      reachHand(arm,torso,hand,true);
      if(s>0){
        turnPalm(arm,signal,1.38,-.2,.16*confirm);
        grasp(arm,(i?.63:.32)*(1-signal)+.09*signal,.8*signal,i?1-signal:0);
      }else grasp(arm,i?.72:.18,i?0:.23);
    }
    drape(actor,t,.03,.35*look);
  }
}

export function workshopTeam(bay,phone) {
  const casts=new WeakMap();
  const shadow=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`varying vec2 q;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        q=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader:`varying vec2 q;
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        gl_FragColor=vec4(.015,.042,.068,.56*pow(max(0.,1.-dot(q,q)),2.));
      }`,
  });
  const footprints=new T.Group();
  for(const [x,z] of spots){
    const contact=new T.Mesh(new T.PlaneGeometry(1.3,.95),shadow);
    contact.position.set(x,.007,z);
    contact.rotation.x=-Math.PI/2;
    footprints.add(contact);
  }
  bay.add(footprints);
  let active,begin,last,lastPose,wasEditing;
  return (current,editing,still,now,design)=>{
    const crew=editing && !design ? null : current.crew;
    footprints.visible=!!crew;
    if(crew && !casts.has(crew))casts.set(crew,team(crew));
    const cast=casts.get(crew);
    const changed=cast!==active || editing!==wasEditing;
    if(changed){
      active?.adjust?.(null,now,still,footprints);
      active?.group.removeFromParent();
      active=cast;
      wasEditing=editing;
      if(cast)bay.add(cast.group);
      spots.forEach(([x,z],i)=>footprints.children[i].position.set(x,.007,z));
      begin=now;
    }
    if(!cast)return changed;
    if(editing){
      cast.adjust??=adjustmentTeam(cast);
      return cast.adjust(design,now,still,footprints)||changed;
    }
    // Between inspections hold the matching end pose without redrawing.
    const phase=still?0:Math.min(6000,(now-begin)%7500);
    if(!changed && (phase===lastPose || now-last<(phone?29:14)))return false;
    last=now;
    lastPose=phase;
    inspect(cast,phase/1000,current.session.aircraftId==='qx25');
    return true;
  };
}
