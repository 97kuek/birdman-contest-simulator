import { Group, MathUtils, Vector3 } from 'three';
import { rescueHull } from './marine-gear.js';
import { copyMember } from './crew-model.js';
import { poseRunner, reachHand, resetRunner } from './crew-motion.js';
import { grasp, turnPalm } from './crew-study/hands.js';
import { expression } from './crew-study/movement.js';
import { drape } from './crew-study/fabric.js';

const {smoothstep}=MathUtils;

// The camera launch stays outside the span. A smaller inflatable meets the
// pilot in front of the nose, with a crouching teammate at its bow.
export function rescueDinghy(facility) {
  const boat=new Group(),hand=new Vector3();
  boat.name='救助艇';
  boat.layers.enable(1);
  boat.visible=false;
  facility.add(boat);
  let helper,source;
  function prepare(crew) {
    if(!helper) {
      const shell=rescueHull();
      shell.layers.enable(1);
      boat.add(shell);
    }
    if(source!==crew) {
      source=crew;
      helper?.root.removeFromParent();
      helper=copyMember(crew.members[2]);
      helper.root.visible=true;
      helper.root.getObjectByName('翼の保持索')?.removeFromParent();
      helper.root.position.set(.71,.12,-.14);
      helper.root.rotation.set(0,-.64,0);
      boat.add(helper.root);
      resetRunner(helper);
    }
  }
  function update(crew,base,point,t,reaction) {
    boat.visible=!!point;
    if(!point)return;
    prepare(crew);
    const {highlight,official,close}=reaction;
    const bearing=Math.atan2(base.position.x-point.x,base.position.z-point.z)+.57;
    const drift=1-smoothstep(t,-.36,1.43);
    boat.rotation.set(.027*Math.sin(t*3),bearing,.018*Math.sin(t*2.2),'YXZ');
    boat.position.set(-1.59-.74*drift,0,1.23+.14*drift).applyAxisAngle(boat.up,bearing).add(point);
    boat.position.y=.026*Math.sin(t*3.7-.55);
    const {head,torso,arms}=helper;
    const wave=smoothstep(t,-.08,.49)*(1-smoothstep(t,2.36,3.12));
    const beat=Math.sin(t*8.5);
    const nod=Math.sin(Math.PI*smoothstep(t,.1,.74))**2;
    const cheer=(highlight||official)?wave*(.5+.5*beat):0;
    poseRunner(helper,0,0,null,0,0,0,0,0,false,{
      shift:.028*wave,dip:.47-.052*cheer,lean:-.56+.18*wave-.085*nod,twist:.18,roll:.065*wave,
    });
    head.rotation.set(.06-.24*nod-.15*cheer,.06,.12*wave);
    expression(head,.27,highlight||official?1:.72,1-smoothstep(Math.abs(t-.32),.02,.1),wave*(close?.34:.72));
    for(const arm of arms){
      const s=arm.sign,raised=s>0?wave:official?wave*.95:0;
      hand.set(s*.25,.34,-.49).lerp(arm.grip.set(s*(.31+.10*beat),1.02+.09*cheer,-.35),raised);
      reachHand(arm,torso,hand,true);
      turnPalm(arm,raised,1.48,0,s*.49*beat);
      grasp(arm,.27-.19*raised,.82*raised);
    }
    drape(helper,t,.18,.12*beat);
  }
  return Object.assign(update,{prepare});
}
