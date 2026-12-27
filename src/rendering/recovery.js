import { grasp } from './crew-study/hands.js';
import { drape } from './crew-study/fabric.js';
import { Quaternion, Color, Float32BufferAttribute, Group, MathUtils, Mesh, MeshStandardMaterial, TorusGeometry, Vector3 } from 'three';
import { copyMember } from './crew-model.js';
import { poseRunner, reachHand, resetRunner } from './crew-motion.js';
import { expression } from './crew-study/movement.js';
import { rescueDinghy } from './rescue-dinghy.js';

// Staged during the team's cutaway. The flight and replay never acquire
// an extra pilot, nor do we mutate the seated pilot's animated transforms.
export function pickupPoint(out,base) {
  out.set(0,0,-1).applyQuaternion(base.quaternion);
  out.y=0;
  out.normalize().multiplyScalar(4.9).add(base.position);
  out.y=.035;
  return out;
}

export function recoveryScene(facility) {
  const welcome=rescueDinghy(facility);
  const pickup = new Group(), palm = new Vector3(), towardCamera = new Vector3();
  const ring=new TorusGeometry(.395,.088,14,64).toNonIndexed();
  const paint=new Color(), colours=[];
  for(let i=0;i<ring.attributes.position.count;i+=6){
    const band=Math.floor(i/6)%16;
    paint.setHex(band>=6 && band<9 ? 0xfff8e3 : 0xff5619);
    for(let j=0;j<6;j++)colours.push(paint.r,paint.g,paint.b);
  }
  ring.setAttribute('color',new Float32BufferAttribute(colours,3));
  const buoy = new Mesh(ring,new MeshStandardMaterial({vertexColors:true,roughness:.47}));
  buoy.rotation.x = Math.PI/2;
  pickup.add(buoy);
  pickup.visible = false;
  facility.add(pickup);
  let swimmer, seat, visible;
  const openPalm = new Quaternion(), up = new Vector3(0,1,0);
  const wrist=new Quaternion(),wag=new Quaternion();
  const right=new Vector3(1,0,0),front=new Vector3(0,0,1);
  const {smoothstep} = MathUtils;
  function prepare(current) {
    const head = current.model.getObjectByName('sport-head');
    if (!swimmer || swimmer.crew !== current.crew) {
      swimmer?.root.removeFromParent();
      swimmer = copyMember(current.crew.members[1]);
      swimmer.root.visible=true;
      swimmer.crew = current.crew;
      swimmer.root.getObjectByName('翼の保持索')?.removeFromParent();
      pickup.add(swimmer.root);
      resetRunner(swimmer);
      poseRunner(swimmer,0,0,null,0,0);
      if (head) {
        swimmer.head.geometry = head.geometry;
        swimmer.head.material = head.material;
        swimmer.head.updateMorphTargets();
      }
    }
  }
  function update(current,base,camera,elapsed,reaction = {}) {
    if (seat) seat.visible = visible;
    seat = null;
    pickup.visible = elapsed > 1;
    if (!pickup.visible) {
      welcome(null,base,null,0,reaction);
      return;
    }
    const {success:celebrate,close,highlight,official}=reaction;
    seat = current.model.getObjectByName('pilot');
    visible = seat.visible;
    seat.visible = false;
    if (swimmer?.crew !== current.crew) prepare(current);
    const {root,torso,arms} = swimmer;
    // Orbiting changes the direction of the wave, never the swimmer's position.
    pickupPoint(pickup.position,base);
    // The deck reaction ends at 2.3s. Let the pilot catch their breath
    // before answering the team. A short flight gets a smaller acknowledgment.
    const t = elapsed - 2.3;
    welcome(current.crew,base,pickup.position,t,reaction);
    const best=official||highlight;
    const sigh=celebrate?0:(close?1:.64)*Math.sin(Math.PI*smoothstep(t,-.12,1.3))**2;
    const rise = smoothstep(t,.12,.65);
    const nod = Math.sin(Math.PI*smoothstep(t,.09,.63))**2;
    const breath = Math.sin(t*3.1);
    const waveTime = t - (close ? .84 : celebrate ? 0 : .43);
    const signal = smoothstep(waveTime,.31,.95)*(1-smoothstep(waveTime,celebrate?3.32:2.24,celebrate?4.15:3.02));
    const gesture = signal * (best ? 1.08 : celebrate ? 1 : close ? .65 : .78);
    const pump=best ? signal*(.5+.5*Math.cos(waveTime*8.1)) : 0;
    const phase = (celebrate ? 8.1 : 5.8)*waveTime + .28*Math.sin(3*waveTime);
    const sweep = Math.sin(phase-.64)*(celebrate ? 1 : .62);
    const roll = .036*Math.sin(elapsed*2.6);
    const heave = .036*Math.sin(elapsed*3.7)+.013*Math.sin(elapsed*2.22);
    pickup.position.y += heave;
    facility.worldToLocal(towardCamera.copy(camera.position)).sub(pickup.position);
    pickup.rotation.y = Math.atan2(-towardCamera.x,-towardCamera.z);
    buoy.rotation.set(Math.PI/2-.022*breath,0,roll-.05*gesture,'ZXY');
    root.position.set(0,-1.115+.023*rise+.011*breath-.018*nod+.055*pump-.046*sigh,0);
    root.rotation.set(0,0,roll);
    torso.rotation.set(-.09+.051*rise+.02*breath-.15*sigh,-.13*gesture,.059*gesture*sweep);
    torso.updateMatrix();
    const thanks=smoothstep(t,.45,1.1)*(1-smoothstep(t,1.28,1.95));
    const look = .36*thanks+.32*(1-smoothstep(t,-.04,.6))+.17*Math.sin(t*1.81)*(1-.7*gesture);
    swimmer.head.rotation.set(.125*rise-.23*nod+.017*breath-.21*sigh+.08*pump-.12*thanks,look,-.073*gesture-.023*breath);
    const blink=1-smoothstep(Math.abs(elapsed%3.46-2.57),.038,.14);
    expression(swimmer.head,-look*2,(best?1:celebrate?.82:.57)*rise-.7*sigh,
      Math.max(blink,sigh**5),.21*(1-rise)+(best?.76:celebrate?.48:.16)*gesture);
    for (const arm of arms) {
      // The resting wrist stays on the buoy as the torso rises.
      const s=arm.sign;
      palm.set(s*.293,-.237,-.068).applyQuaternion(buoy.quaternion);
      palm.sub(root.position).applyAxisAngle(front,-roll).divideScalar(swimmer.scale);
      if (s>0 || official) {
        palm.x += s*gesture*(.031+(best?.062:.136)*sweep);
        palm.y += gesture*(.641+.043*Math.cos(phase))-.13*pump;
        palm.z -= gesture*.077+.14*signal*(1-signal);
      }
      reachHand(arm,torso,palm,true);
      const open=s>0||official?signal:0;
      const fist=best&&!official;
      grasp(arm,.43*(1-open)+open*(fist?.98:.103+.063*sweep),open*(.84+.1*sweep),
        0,open*Math.cos(phase-.41));
      if(open>0 && !fist) {
        // Keep the palm facing the team. The wrist follows the elbow.
        openPalm.setFromAxisAngle(up,.16*Math.cos(phase));
        arm.end.quaternion.slerp(openPalm.multiply(wrist.setFromAxisAngle(right,Math.PI/2))
          .premultiply(wag.setFromAxisAngle(front,-s*.52*sweep)),signal);
      }
    }
    drape(swimmer,t,.15,.29*breath+.28*(1-rise));
  }
  return Object.assign(update,{prepare, prepareBoat:welcome.prepare});
}
