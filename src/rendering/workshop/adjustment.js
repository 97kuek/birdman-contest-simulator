import { BoxGeometry, CylinderGeometry, Group, MathUtils, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { sparZ, wingRise } from '../../domain/trainer.js';
import { wingBendShape } from '../../domain/wing-structure.js';
import { poseRunner, reachHand, resetRunner } from '../crew-motion.js';
import { grasp, turnPalm } from '../crew-study/hands.js';
import { drape } from '../crew-study/fabric.js';
import { expression } from '../crew-study/movement.js';

const {smoothstep}=MathUtils;
const hand=new Vector3();
const station=.895;
const bend=wingBendShape('ryukai',station);

// A padded, telescoping support keeps hands within reach even at maximum
// dihedral. It follows the spar, leaving the tip and drag handle clear.
function support() {
  const group=new Group();
  const stem=new Mesh(new CylinderGeometry(.016,.019,1,8),new MeshStandardMaterial({color:0x266776}));
  const pad=new Mesh(new BoxGeometry(.086,.048,.21),new MeshStandardMaterial({color:0xf39a23}));
  group.add(stem,pad);
  return {group,stem,pad};
}

function carry(actor,pole,profile,tip,side,dt,reset,t) {
  const {root,head,torso,arms,scale}=actor;
  const d=profile.trainer;
  const x=side*d.span*station/2, z=sparZ(station)+profile.wingAft;
  const y=1.42+wingRise(d,x)+tip*bend-.023;
  pole.group.position.set(x,0,z);
  pole.stem.scale.y=y-.62;
  pole.stem.position.y=.58+pole.stem.scale.y/2;
  pole.pad.position.y=y-.024;
  const speed=reset?0:Math.min(1.7,Math.abs(x-root.position.x)/Math.max(dt,.016));
  root.position.set(x,0,z-.43*scale);
  root.rotation.y=Math.PI;
  if(reset || !speed) resetRunner(actor);
  const lift=smoothstep(y,1.38,2.25);
  poseRunner(actor,speed,dt,'Catch',0,0,0,0,0,true,{
    shift:0,dip:.035*(1-lift),lean:-.075+.14*lift,twist:0,roll:0,
  });
  head.rotation.set(.17+.43*lift,side*.25,0);
  expression(head,-side*.4,.35,0);
  for(const arm of arms) {
    const high=arm.sign===side;
    hand.set(.048*arm.sign,(high?1.21+.25*lift:.92+.18*lift)/scale,-.39);
    reachHand(arm,torso,hand,true);
    turnPalm(arm,1,0,arm.sign*.25,-arm.sign*Math.PI/2);
    grasp(arm,.91);
  }
  drape(actor,t,.09);
}

function acknowledge({actors,board},profile,balanced,t) {
  const actor=actors[1], {root,head,torso,arms}=actor;
  const up=smoothstep(t,.04,.36), nod=Math.sin(Math.PI*smoothstep(t,.32,.96))**2;
  const signal=balanced?up*(1-smoothstep(t,1.05,1.56)):0;
  root.position.set(1.32,0,2.68+profile.boomDelta-profile.cg);
  root.rotation.y=1.82;
  resetRunner(actor);
  poseRunner(actor,0,0,null,0,0,0,0,0,false,{
    shift:.043*signal,dip:.025+.048*nod,lean:-.12+.11*up-.09*nod,twist:.21*up,roll:0,
  });
  head.rotation.set(-.47+.53*up-.38*nod,.32*up,-.06*signal);
  expression(head,-.52*up,.17+(balanced?.75:.18)*up,nod**6,.32*signal);
  board.position.set(-.057,1.08-.07*signal,-.365);
  board.rotation.x=-.88+.34*signal;
  board.updateMatrix();
  for(const arm of arms){
    const wave=arm.sign>0?signal:0;
    hand.set(arm.sign*.115,-.055,.02).applyMatrix4(board.matrix);
    hand.lerp(arm.grip.set(.37,1.58+.07*nod,-.25),wave);
    reachHand(arm,torso,hand,true);
    turnPalm(arm,wave,1.52,-.24,-.19);
    grasp(arm,.7-.62*wave,.85*wave);
  }
  drape(actor,t,.02,.14*up);
}

export function adjustmentTeam(cast) {
  const poles=[support(),support()];
  for(const pole of poles)cast.group.add(pole.group);
  let previous,start,last,done;
  return (design,now,still,shadows)=>{
    const {actors,chest,board}=cast;
    const {profile,focus,balanced,tip}=design??{};
    const wing=focus==='wing'||focus==='bend', tail=focus==='tail'||focus==='trim';
    const reset=focus!==previous?.focus;
    const change=reset || profile!==previous?.profile || tip!==previous?.tip || balanced!==previous?.balanced;
    if(!change && (done || now-last<32))return false;
    if(reset || balanced!==previous?.balanced)start=now;
    const dt=(now-last)/1000||0;
    last=now;
    previous={profile,focus,balanced,tip};
    const t=still?1.6:Math.min(1.6,(now-start)/1000);
    // One final standing pose after a drag. No idle redraws in the editor.
    done=!design || (tail&&balanced ? t===1.6 : !wing || !change || still);
    board.visible=!design||tail;
    chest.visible=!design;
    for(const pole of poles)pole.group.visible=wing;
    for(const [i,actor] of actors.entries()){
      const shadow=shadows.children[i];
      shadow.visible=actor.root.visible=!design || (wing && i<2 && (focus!=='bend'||i===0)) || (tail && i===1);
      if(!design || !actor.root.visible)continue;
      if(wing)carry(actor,poles[i],profile,tip,i?1:-1,dt,reset||still,t);
      else acknowledge(cast,profile,balanced,balanced?t:0);
      shadow.position.copy(actor.root.position).y=.007;
    }
    if(focus==='bend')poles[1].group.visible=false;
    return true;
  };
}
