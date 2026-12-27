import { createWingHandlingLine, holdLine } from './wing-handling-line.js';
import { sparAt, handlingStation } from '../domain/ren-wing.js';
import { tyreRadius } from '../domain/ren-wheels.js';
import { grasp, turnPalm } from './crew-study/hands.js';
import { drape } from './crew-study/fabric.js';
import * as T from 'three';
import { createCrewMembers } from './crew-model.js';
import { poseRunner, reachHand, resetRunner } from './crew-motion.js';
import { deckHeight, deckRun } from './launch-deck.js';
import { wingRise, wingSection } from '../domain/trainer.js';
import { wingBendShape } from '../domain/wing-structure.js';
import { expression } from './crew-study/movement.js';

const slope=(deckHeight(deckRun)-1.15)/148;
const stations=[.54,1.9,3.28,4.76,6.35];
const sag=-.13;
const {sin,cos}=Math;

// Each clone keeps the original rig, with a different stride phase, stature
// and spacing. Let the carriers look between their grip and the gangway.
function teamOnRamp(crewModel,team,withPilot) {
  const members=createCrewMembers(crewModel,team,withPilot?11:10);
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
// The section formula locates the spar. Measure the skin once on the bent
// model, at each hand's actual span and chord. Cache in aircraft coordinates
// so the moving camera, model yaw and ramp pitch never move a grip.
const underside=new WeakMap();
function seatPalm(model,arm,slot,scale){
  let samples=underside.get(model);
  if(!samples){
    model.updateWorldMatrix(true,true);
    samples=[];
    underside.set(model,samples);
  }
  const index=2*slot+(arm.sign>0?1:0);
  if(!samples[index]){
    const origin=arm.grip.clone();
    origin.y-=.28;
    const up=new T.Vector3(0,1,0).transformDirection(model.matrixWorld);
    const ray=new T.Raycaster(model.localToWorld(origin),up,0,.6);
    const wing=model.getObjectByName('main-wing');
    const hit=ray.intersectObject(wing,true)[0];
    let plane=hit?model.worldToLocal(hit.point).y:arm.grip.y+.061;
    const normal=hit ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
      .transformDirection(model.matrixWorld.clone().invert()) : new T.Vector3(0,1,0);
    if(normal.y<0)normal.negate();
    // A seam or a rib edge is not a supporting surface.
    if(normal.y<.9)normal.set(0,1,0);
    // The adjustable wing can place a wrist right by the curved leading
    // edge. Seat the width of the palm, not just its centre, below the skin.
    if(model.userData.trainer && hit){
      for(const dz of [-.035,.035]){
        const probe=arm.grip.clone();
        probe.y-=.28;
        probe.z+=dz*scale;
        ray.set(model.localToWorld(probe),up);
        const lip=ray.intersectObject(wing,true)[0];
        if(lip){
          const support=model.worldToLocal(lip.point).y+dz*scale*normal.z/normal.y;
          if(support>plane-.04)plane=Math.min(plane,support);
        }
      }
    }
    samples[index]={height:plane,normal};
  }
  // The palm is 25 mm thick at its centre, 21 mm ahead of the wrist.
  // Allow 2 mm for the angle of the support hand below.
  arm.grip.y=samples[index].height-.027*scale;
  arm.contactNormal??=new T.Vector3();
  arm.contactNormal.copy(samples[index].normal).transformDirection(model.matrix);
}

export function transportPose(time) {
  // Local +X is the starboard wing. On the gangway +Z points to shore.
  const z=39-1.35*time;
  const floor=deckHeight(deckRun)-(z-20)*slope;
  return { z, floor, height:floor+1.21+.012*Math.sin(time*10), yaw:-Math.PI/2, pitch:Math.atan(slope) };
}

// Soft contact at shoe scale is below the sun shadow map's texel size on
// phones. One instanced layer follows both feet on the inclined gangway.
function footShadows(group) {
  const size=48, data=new Uint8Array(size*size*4);
  for(let i=0;i<size*size;i++) {
    const x=(i%size+.5)*2/size-1, y=(Math.floor(i/size)+.5)*2/size-1;
    data.set([255,255,255,Math.round(168*Math.max(0,1-x*x-y*y)**3)],4*i);
  }
  const map=new T.DataTexture(data,size,size);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  const shade=new T.MeshBasicMaterial({map,color:0x0b1c24,transparent:true,depthWrite:false});
  const shadows=new T.InstancedMesh(new T.PlaneGeometry(1,1),shade,stations.length*4+2);
  shadows.frustumCulled=false;
  group.add(shadows);
  const foot=new T.Object3D();
  return (members,floor,z)=>{
    let index=0;
    for(const {root,legs} of members) {
      root.updateMatrix();
      for(const leg of legs) {
        const shoe=leg.end;
        shoe.updateMatrix();
        const p=foot.position.set(0,-.076,-.052).applyMatrix4(shoe.matrix).applyMatrix4(root.matrix);
        const deck=floor-(p.z-z)*slope;
        const contact=1-T.MathUtils.smoothstep(p.y-deck,0,.1);
        p.y=deck+.003;
        foot.rotation.set(Math.atan(slope)-Math.PI/2,0,0);
        foot.scale.set(.28+.18*contact,.46+.21*contact,1);
        foot.updateMatrix();
        shadows.setMatrixAt(index++,foot.matrix);
      }
    }
    shadows.count=index;
    shadows.instanceMatrix.needsUpdate=true;
  };
}

// The pilot walks alongside the spar, glances across and acknowledges
// the second carrier's check. Keep the pilot inside the 4 m gangway.
function walkPilot(member,time,dt,start,floor,z,station) {
  const {root,head,torso,arms}=member;
  const exchange=T.MathUtils.smoothstep(time,.26,.68)*(1-T.MathUtils.smoothstep(time,1.62,2.12));
  const nod=sin(Math.PI*T.MathUtils.smoothstep(time,1.04,1.63))**2;
  root.position.set(1.18,floor-slope*station,z+station);
  root.rotation.y=.23+.19*exchange;
  if(start)resetRunner(member,0);
  poseRunner(member,1.35,start?0:dt,'Run',0,0,-slope*cos(root.rotation.y),slope*sin(root.rotation.y),0,true);
  const inspect=T.MathUtils.smoothstep(time,1.85,2.55)*(1-T.MathUtils.smoothstep(time,3.03,3.75));
  const step=sin(member.stride*2*Math.PI);
  head.rotation.set(-torso.rotation.x-.27*nod+.12*inspect-.024*step,.06+.66*exchange-.34*inspect,-.08*exchange-.48*torso.rotation.z);
  const wave=T.MathUtils.smoothstep(time,.48,.87)*(1-T.MathUtils.smoothstep(time,1.46,1.93));
  const arc=sin(10*(time-.86))*wave;
  expression(head,-.85*exchange+.7*inspect,.9*exchange+.18*inspect,undefined,.55*nod);
  for(const arm of arms){
    // The opposite arm leads the planted heel. Lift the elbow before the wave.
    const swing=arm.sign*cos(2*Math.PI*member.stride-.23);
    const prepare=T.MathUtils.smoothstep(time,.22,.54)*(1-T.MathUtils.smoothstep(time,.54,.91));
    arm.freeHand.set(arm.sign*.25,.77+.06*swing,-.16-.24*swing);
    if(arm.sign<0) {
      arm.freeHand.y+=.18*prepare;
      arm.freeHand.z-=.14*prepare;
    }
    if(arm.sign<0)arm.freeHand.lerp(arm.grip.set(-.38+.099*arc,1.53+.064*wave-.07*nod,-.31),wave);
    reachHand(arm,torso,arm.freeHand,true);
    const signal=arm.sign<0?wave:0;
    turnPalm(arm,signal,1.39,.21,-.41*arc);
    grasp(arm,.38*(1-signal)+signal*(.086+.055*arc),.92*signal,0,signal*cos(time*10));
  }
  drape(member,time,.6);
}

export function createTransport(facility,crewModel,prepareCrew) {
  const group=new T.Group();
  const camera=new T.PerspectiveCamera(46,1,.12,56000);
  group.add(camera);
  facility.add(group);
  group.visible=false;
  const target=new T.Vector3(),palmRotation=new T.Quaternion();
  const teams=new Map();
  const contact=footShadows(group);
  let previous=-1, lastModel;
  return (current,time,aspect,render)=>{
    const dt=Math.max(0,time-previous);
    const start=current.model!==lastModel || time<=previous || dt>.4;
    lastModel=current.model;
    previous=time;
    const {z,floor,height:base,yaw,pitch}=transportPose(time);
    const {model,session}=current;
    const team=session.aircraftId==='custom'?'ryukai':session.aircraftId;
    const rolling=model.userData.rollingClearance;
    const qx=team==='qx25';
    // The QX wing is mounted low on the pod, 45 cm below the Ryukai spar.
    const height=rolling ? floor+rolling*Math.hypot(1,slope) : base+(qx ? .435 : 0);
    const roster=prepareCrew ? session.aircraftId : team;
    if (!teams.has(roster)) {
      const members=teamOnRamp(crewModel,team,prepareCrew);
      prepareCrew?.(members,roster);
      if(rolling)for(const member of members.slice(8,10))member.line=createWingHandlingLine(crewModel,member);
      teams.set(roster,members);
    }
    const carriers=teams.get(roster);
    const pilot=model.getObjectByName('pilot');
    const parent=model.parent;
    const visible=pilot.visible;
    pilot.visible=false;
    const wheel=rolling ? time*1.35/tyreRadius : 0;
    const parked=session.onDeck;
    const wing=rolling ? parked.wing : {leftTip:sag,rightTip:sag};
    model.userData.poseMechanisms({t:1,frontWheelAngle:wheel,rearWheelAngle:wheel,wing});
    group.visible=true;
    try {
      group.add(model,...carriers.map(m=>m.root));
      poseTransport();
      render(camera,model);
    } finally {
      group.visible=false;
      group.remove(...carriers.map(m=>m.root));
      parent.add(model);
      pilot.visible=visible;
      model.position.set(0,0,0);
      model.rotation.set(0,0,0);
      model.userData.poseMechanisms(parked);
    }
    function poseTransport() {
      model.position.set(0,height,z);
      model.rotation.set(pitch,yaw+.004*sin(time*2.34),.0035*sin(time*4.7),'XYZ');
      model.updateMatrix();
      const design=model.userData.trainer;
      const spar=model.getObjectByName('main-wing');
      const wingX=-(spar?.position.z ?? 0);
      // The handling eye and its carrier move together on the shorter wing.
      // Bend is still evaluated in the reference wing's local coordinates.
      const lineX=handlingStation*(spar?.scale.x ?? 1);
      const reach=design?Math.min(6,design.span*design.joint*.005+.32):6;
      carriers.forEach((member,i)=>{
        if(i===10)return walkPilot(member,time,dt,start,floor,z,.28-stations[2]*reach/6.35);
        const side=i%2?1:-1;
        const row=Math.floor(i/2);
        const escort=rolling && row>0 && !member.line;
        const station=side*(member.line ? lineX-.24 : row ? stations[row]*reach/6.35 : stations[0]);
        const sway=sin(time*2.1+member.phase);
        const stagger=.047*sin(time*2.9+member.phase)+.029*side;
        const x=(row===0 ? -1.17 : wingX+(rolling ? (escort ? (row%2 ? .69 : -.78) : -.48) : row%2 ? .203 : -.364))+.018*sway;
        const root=member.root;
        root.position.set(x,floor-slope*(station+stagger),z+station+stagger);
        const inward=row===0?-1:row%2?1:-1;
        root.rotation.y=(escort ? .05 : row===0?-Math.PI/2+.79*side:inward*.76)+.075*sway;
        if(start) resetRunner(member,0);
        for (const arm of member.arms) {
          // Grips are fixed on the aircraft. Walk and shift the shoulders
          // relative to them, rather than translating the hands with the feet.
          // Local +X rotates towards -Z for positive yaw. The opposite
          // sign crosses both forearms in front of the carrier's face.
          if(escort)continue;
          const along=station-.106-arm.sign*.184*inward;
          if (row===0) {
            arm.grip.set(side*(qx ? .18 : .115),rolling ? .60 : qx ? -.315 : .105,(rolling ? .83 : .91)-arm.sign*.10);
          } else if(member.line) {
            holdLine(arm);
            continue;
          } else {
            const depth=inward>0?-.104:.265;
            arm.grip.set(along,wingUnderside(qx,design,along)-.061,depth-wingX-arm.sign*.165);
            if(member.animateKit)seatPalm(model,arm,i,member.scale);
          }
          arm.grip.applyMatrix4(model.matrix).sub(root.position)
            .applyAxisAngle(T.Object3D.DEFAULT_UP,-root.rotation.y).divideScalar(member.scale);
        }
        const speed=1.35-.047*2.9*cos(time*2.9+member.phase);
        poseRunner(member,speed,start?0:dt,escort?'Run':'Catch',.45+.1*sway,escort?0:.12,
          -slope*cos(root.rotation.y),slope*sin(root.rotation.y),escort?0:1,true);
        // Start with eyes on the route. Each pair checks the load in turn.
        // The left centre carrier looks over at the pilot before the reply.
        const beat=time-(i===4?.06:1.3+row*.55+side*.22);
        const check=T.MathUtils.smoothstep(beat,0,.36)*(1-T.MathUtils.smoothstep(beat,1.12,1.65));
        const nod=sin(Math.PI*T.MathUtils.smoothstep(beat,.52,1.04))**2;
        const turn=i===4?-1:inward;
        member.head.rotation.y+=turn*((i===4?1.28:1.14)*check-.54);
        member.head.rotation.x+=.12*check-.12-.21*nod-.69*member.torso.rotation.x;
        member.head.rotation.z-=.5*member.torso.rotation.z+.07*turn*check;
        const eyes=T.MathUtils.smoothstep(beat,-.13,.19)*(1-T.MathUtils.smoothstep(beat,.94,1.46));
        expression(member.head,turn*(.66-1.44*eyes),-.34+.99*check,undefined,i===4?.38*nod:0);
        for(const arm of member.arms){
          if(escort){
            const swing=arm.sign*cos(2*Math.PI*member.stride-.23);
            reachHand(arm,member.torso,target.set(.25*arm.sign,.78+.055*swing,-.16-.24*swing),true);
            grasp(arm,.36,0);
            continue;
          }
          reachHand(arm,member.torso,target.copy(arm.grip),true,1);
          if(member.line)grasp(arm,.94,.22);
          else if(row && member.animateKit){
            // The wrist flexes while the palm supports the spar. A distant
            // grip needs a little more extension through the fingers.
            const gap=Math.max(0,arm.grip.y-arm.end.position.y);
            const forearm=target.subVectors(arm.end.position,arm.lower.position).normalize();
            const tilt=.093+Math.asin(Math.min(.82,gap/.073))+.025*(1-forearm.y);
            const spread=arm.sign*.24+.24*forearm.x;
            // Palm up. The pads flatten against the lower skin.
            arm.end.rotation.set(.72*tilt,spread,Math.PI-.045*forearm.x,'YXZ');
            grasp(arm,.014+.008*sway,.55);
            const normal=arm.contactNormal.applyAxisAngle(T.Object3D.DEFAULT_UP,-root.rotation.y);
            arm.end.quaternion.premultiply(palmRotation.setFromUnitVectors(T.Object3D.DEFAULT_UP,normal));
          } else grasp(arm,.69+.05*sway,.06);
        }
        if(member.line){
          const tip=side<0 ? wing.leftTip : wing.rightTip;
          target.set(side*lineX,sparAt(handlingStation,tip),.03-wingX).applyMatrix4(model.matrix).sub(root.position)
            .applyAxisAngle(T.Object3D.DEFAULT_UP,-root.rotation.y).divideScalar(member.scale);
          member.line.pose(target,0,speed);
        }
        drape(member,time,.44);
      });
      contact(carriers,floor,z);
      // Begin level with the carriers. Cross the nose only once the camera
      // is clear of the pod, then reveal the whole gangway and the lake.
      const t=T.MathUtils.smoothstep(time,1.1,4.8);
      camera.aspect=aspect;
      camera.fov=T.MathUtils.lerp(Math.max(44,2*Math.atan(.47/aspect)*180/Math.PI),aspect<1?60:44,t);
      camera.updateProjectionMatrix();
      camera.position.set(1.95+12.85*t,floor+1.34+7.16*t,z-4.93+18.93*t);
      group.updateWorldMatrix(true,true);
      camera.lookAt(facility.localToWorld(target.set(.48*(1-t),floor+1.27+.08*t,z-2.78+.58*t)));
    }
  };
}
