import { grasp, turnPalm } from './crew-study/hands.js';
import { drape } from './crew-study/fabric.js';
import { MathUtils, Vector3, Quaternion, InstancedMesh, MeshBasicMaterial, PlaneGeometry, Object3D, DoubleSide, Color } from 'three';
import { copyMember } from './crew-model.js';
import { poseRunner, reachHand, resetRunner } from './crew-motion.js';
import { expression } from './crew-study/movement.js';
import { deckHeight, deckSlope } from './launch-deck.js';

const { smoothstep, radToDeg } = MathUtils;
const hand = new Vector3(), palm = new Vector3();

// Keep the contact beats fixed when the runners swap roles. The camera
// and the hands share the same deck-space target and shot clock.
const palmX = .47;
const castOrder = [1,0,2];
function react(actor, shot, partner, lead) {
  const {success, seconds, highlight, close, official, perfect, variant=0} = shot;
  const { side, root, head, torso, arms } = actor;
  const role = side*lead;
  const t = Math.max(0, seconds - (role + 1) * .11);
  const big = official || perfect;
  const wave = variant===1 && success && role===1;
  const reachOut = !success && role===-1;
  const encouragement = reachOut ? smoothstep(t,.89,1.48)*(1-smoothstep(t,1.88,2.29)) : 0;
  const rise = smoothstep(t, .16, .55);
  const load = smoothstep(t,0,.18)*(1-smoothstep(t,.18,.36));
  const land = smoothstep(t,.58,.71)*(1-smoothstep(t,.71,.96));
  const settle = smoothstep(t,1.35,2.15);
  const jump = role===1 && success && (!wave || big);
  // A short free-flight arc, followed by knee compression on landing.
  const flight = big ? .40 : highlight ? .37 : .31;
  const air = MathUtils.clamp(t-.32,0,flight);
  const lift = jump ? .5*9.81*air*(flight-air) : 0;
  const bounce = Math.sin(2 * Math.PI * (t - .28) / .63) * rise * (1 - smoothstep(t, 1, 2));
  const turn = smoothstep(t, .65, 1.1) * (1 - smoothstep(t, 1.5, 2.13));
  // Track the pilot with the upper body while keeping planted feet fixed.
  const watching = 1-smoothstep(t,.04,.55);
  const z = 4.8 + (role === 1 ? .23 : role === -1 ? -.05 : 0);
  root.position.set(.94 * side, deckHeight(z), z);
  const meet = success && role <= 0 ? smoothstep(seconds,.48,.94)*(1-smoothstep(seconds,1.22,1.85)) : 0;
  const inward = role === -1 ? lead : -lead;
  root.position.y += lift;
  root.rotation.y = side * .19;
  // The outside runner sees the centre runner look down, reaches over,
  // then gets a nod back. Keep the shoulder as a moving target in deck space.
  const consoleMate = !success && role===1 ? smoothstep(seconds,.67,1.32)*(1-smoothstep(seconds,1.78,2.28)) : 0;
  const acknowledge = !success && side===0 ? smoothstep(seconds,1.21,1.68) : 0;
  const nod = acknowledge * Math.sin(Math.PI*smoothstep(seconds,1.69,2.18))**2;
  const wince = success ? 0 : (close?1:.55)*smoothstep(t,.08,.29)*(1-smoothstep(t,.61,1.2));
  const weight = success ? inward*.054*meet : .054*(side||lead)*rise-.19*lead*consoleMate;
  resetRunner(actor);
  poseRunner(actor, 0, 0, null, 0, 0, deckSlope * Math.cos(root.rotation.y), deckSlope * Math.sin(root.rotation.y),0,false,{
    shift:weight, dip:.082*load+(jump?.085:.021)*land+(success?0:.068*rise),
    lean:-.18*load-.12*land+(success ? .09*rise+.065*bounce : -.29*rise+.13*wince+.20*acknowledge+.14*consoleMate),
    twist:side*.23*watching-inward*.62*meet+lead*(.53*consoleMate-.31*acknowledge-.22*encouragement),
    roll:-weight+(success ? side*.082*bounce : -.046*side*rise),
  });
  head.rotation.x -= (.13+.06*role)*watching;
  head.rotation.y -= side*.34*watching;
  head.rotation.x += success ? .1 * rise + .07 * bounce : -.3 * rise + .11 * turn;
  head.rotation.y += success ? -inward * .46 * turn : (side ? .42 * side * turn : .14 * rise * Math.sin(8 * t));
  // One looks for the pilot, the others look to each other. Allow the
  // disappointment to register before the team looks back up.
  const glance = smoothstep(t,.42,.71)*(1-smoothstep(t,1.5,1.94));
  const relief = smoothstep(t,1.15,1.95);
  const joy = smoothstep(t,.015,.37)*(1-.28*settle);
  const blink = 1-smoothstep(Math.abs(t-(role===1?.69:.46)),.018,.096);
  const sigh = smoothstep(t,.28,.48)*(1-smoothstep(t,.53,.91));
  head.rotation.x += .21*wince;
  head.rotation.z += (success ? .10*glance : -.12*rise)*(side||.52);
  head.rotation.y += lead*(.35*consoleMate-.61*acknowledge);
  const answer = encouragement*Math.sin(Math.PI*smoothstep(t,1.5,2.03))**2;
  head.rotation.x += .31*encouragement-.19*answer;
  head.rotation.y -= .24*lead*encouragement;
  head.rotation.x += .28*acknowledge-.205*nod+.19*consoleMate;
  const hit = success ? smoothstep(seconds,.93,1)*(1-smoothstep(seconds,1.04,1.19)) : 0;
  const contact = role<=0 ? hit : 0;
  const look = success ? inward*glance : -side*glance+.85*lead*acknowledge;
  const reliefSmile = .46*acknowledge+.49*encouragement;
  const shout = rise*(1-settle)*(.57+.21*Math.sin(t*12+role)+(big?.21:0));
  expression(head, .47*side*watching+look, success ? joy : rise*(-.91+.78*relief)+reliefSmile,
    success ? Math.max(blink,.39*contact,jump ? smoothstep(bounce,.72,1) : 0) : Math.max(blink,.9*sigh,.83*wince),
    success ? Math.min(1,shout+.27*contact) : .31*sigh+.42*answer);
  const face = head.morphTargetInfluences;
  if(face?.length>4)face[4] = .25*Math.sin(8*t+actor.phase)+.45*load-.51*land+.28*contact;
  for (const arm of arms) {
    const s = arm.sign;
    const reach = rise * (success ? 1 : s === (side || lead) ? 1 : 0);
    hand.set(s * (.27 + .105 * reach), .72 + reach * (success ? 1.04 + .1 * bounce : .49), -.21);
    hand.y += .28*load+.16*watching*(s===side?1:.18);
    hand.z -= .16*load;
    if (!success) {
      hand.x -= s * .25 * reach;
      hand.z -= .19 * reach;
      // Let the hands fall to the chest before the runner looks up at
      // the teammate. Leave the eyes clear even at the bottom of the nod.
      if (!side) {
        hand.y -= .19*reach;
        hand.x += s*.16*reach;
        hand.lerp(palm.set(s*.285,1.35,-.38),wince);
      }
    }
    if (meet && s === inward) {
      // Meet in deck coordinates, compensating for the two different statures.
      const gap = .025 + .09 * (1 - smoothstep(seconds,.72,.98) + smoothstep(seconds,1.04,1.4));
      palm.set(-lead*palmX-inward*gap,deckHeight(4.8)+1.75,4.73);
      palm.sub(root.position).applyAxisAngle(root.up,-root.rotation.y).divideScalar(actor.scale);
      hand.lerp(palm,meet);
    } else if (success && (role === 1 || meet)) {
      hand.y -= role === 1 ? (s*lead > 0 ? .12*(1-bounce)-.12 : .8)*rise : .57*meet;
      hand.z -= .13*rise*(jump?1:meet);
    } else if (!success && role === 1) hand.y -= .25*reach;
    if(success) {
      if(jump && s*lead>0)hand.y+=.115*rise*Math.cos(12*(t-.78));
      // Keep both high-five palms above the eye line on the return swing.
      if(role<=0 && s===inward){
        hand.y+=.102*meet*(1-meet);
        hand.z-=.19*smoothstep(seconds,1.26,1.66)*(1-smoothstep(seconds,1.76,2.15));
      }
      hand.y -= settle*(jump && s*lead<0?.12:s===inward?.65:.49);
      hand.x += (1-meet)*s*rise*(.046+.038*Math.sin(t*6.4+side));
    } else {
      hand.z-=.1*rise;
      hand.y-=.15*settle;
      if(consoleMate && s*lead<0) {
        const tap = Math.sin(Math.PI*smoothstep(seconds,1.34,1.62))**2;
        palm.set(.205*lead,.535+.059*tap,.025).applyMatrix4(partner.torso.matrix)
          .multiplyScalar(partner.scale).applyQuaternion(partner.root.quaternion).add(partner.root.position)
          .sub(root.position).applyAxisAngle(root.up,-root.rotation.y).divideScalar(actor.scale);
        hand.lerp(palm,consoleMate);
      }
    }
    // The two inside arms of the unpaired runners used to sweep through
    // each other on the way up. Let the jumper lead with the outside fist
    // while the centre runner keeps the other hand close to the ribs.
    if (success && ((role === 1 && s*lead < 0) || (!side && s*lead > 0))) {
      hand.set(s*.246, .82 + rise*(side ? .28 : .13) + .08*bounce, -.32);
    }
    if (success && role <= 0 && s === inward) {
      const gap = .025 + .066*(1-meet);
      const edge = (-lead*palmX - inward*gap - root.position.x) / actor.scale;
      const projected = hand.x*Math.cos(root.rotation.y)+hand.z*Math.sin(root.rotation.y);
      hand.x -= inward*Math.max(0,inward*(projected-edge))/Math.cos(root.rotation.y);
    }
    const waveHand = wave && s===lead;
    const waveAmount = waveHand ? rise*(1-.6*settle) : 0;
    const sweep = Math.sin(13*(t-.38));
    if (waveHand) hand.lerp(palm.set(s*(.32+.115*sweep),1.72+.06*bounce,-.32),waveAmount);
    if (encouragement && s===inward) {
      // The spare runner signals the pilot while the others exchange a pat.
      const high = close || variant===1;
      hand.lerp(palm.set(s*.31,high ? 1.46+.09*answer : 1.12+.12*answer,-.43),encouragement);
    }
    const clap=s===inward?meet:0;
    reachHand(arm, torso, hand, true, 0, clap);
    const pat=s*lead<0 ? consoleMate : 0;
    if(clap)turnPalm(arm,clap,Math.PI/2,-s*Math.PI/2-root.rotation.y,.06*s*hit);
    else if(!side && wince)turnPalm(arm,wince,1.6,s*1.27,-s*.13);
    else if(pat)turnPalm(arm,pat,-.12,.18*lead);
    else if(waveHand)turnPalm(arm,waveAmount,Math.PI/2,0,-s*.37*sweep);
    else if(encouragement && s===inward)turnPalm(arm,encouragement,1.25,-.3*s);
    const cheer=success ? rise*(1-settle) : 0;
    const fist=jump && !wave && s*lead>0 ? cheer : 0;
    const open=Math.max(clap,cheer*(1-fist),pat,s===inward ? encouragement : 0,waveAmount);
    grasp(arm,.32*(1-open)+.64*fist+clap*.075*hit+.19*pat,
      open*(.86-.29*hit),0,.83*load+.72*rise*(1-rise));
  }
  drape(actor,seconds,.51*rise,.55*load+.25*bounce);
}

// A pair of paper showers behind the deck rail. Sample from shot time
// instead of integrating: pause, replay and slow frames never respawn paper.
function recordSalute() {
  const count = 56;
  const sheet = new InstancedMesh(new PlaneGeometry(.037,.096),
    new MeshBasicMaterial({side:DoubleSide,toneMapped:false}),count);
  sheet.frustumCulled = false;
  const flake = new Object3D();
  const palette = [0xffcc2e,0x20ddc6,0xff7258,0xffffff];
  for (let i=0;i<count;i++) sheet.setColorAt(i,new Color(palette[(i*7+Math.floor(i/4))%4]));
  return (parent,seconds)=>{
    parent.add(sheet);
    sheet.count=0;
    for(let i=0;i<count;i++){
      const seed=i*2.39996;
      const t=seconds-.14-(i%7)*.039;
      if(t<0)continue;
      const y=.61+(5.6+.86*Math.sin(seed))*t-3.62*t*t;
      if(y<.04)continue;
      const side=i%2?1:-1;
      flake.position.set(
        side*(1.22-(.78+.91*Math.cos(seed))*t)+.088*Math.sin(seed+t*8),
        deckHeight(5.68)+y,
        5.68+.35*Math.sin(seed*3)+.21*t
      );
      flake.rotation.set(seed+t*7,t*(6+2*Math.sin(seed)),seed+t*3.7);
      flake.updateMatrix();
      sheet.setMatrixAt(sheet.count++,flake.matrix);
    }
    sheet.instanceMatrix.needsUpdate=true;
    return sheet;
  };
}

// These shots only last for the draw. The user's orbit, camera mode, launch
// grips and the pose used for replay stay untouched between frames.
export function crewCamera(camera, controls, reduceMotion) {
  const casts = new WeakMap();
  const position = new Vector3(), up = new Vector3(), rotation = new Quaternion();
  const aim = new Vector3(), normal = new Vector3(), headRotation = new Quaternion();
  const chestRotation = new Quaternion();
  const joints = Array.from({length: 6},()=>({
    position:new Vector3(), rotation:new Quaternion(), scale:new Vector3(), weights:[],
  }));
  function preserveArms(arms,restore) {
    let i = 0;
    for (const arm of arms) for (const piece of [arm.upper,arm.lower,arm.end]) {
      const pose = joints[i++];
      if (restore) {
        piece.position.copy(pose.position);
        piece.quaternion.copy(pose.rotation);
        piece.scale.copy(pose.scale);
        pose.weights.forEach((w,j)=>piece.morphTargetInfluences[j]=w);
      } else {
        pose.position.copy(piece.position);
        pose.rotation.copy(piece.quaternion);
        pose.scale.copy(piece.scale);
        pose.weights.length=0;
        if(piece.morphTargetInfluences)pose.weights.push(...piece.morphTargetInfluences);
      }
    }
  }
  let active = false, interrupted = false, salute;
  function interrupt() {
    if (active) interrupted = true;
  }
  controls.addEventListener('start', interrupt);
  function prepare(crew) {
    if (casts.has(crew)) return;
    const cast = crew.members.map(copyMember);
    for (const {root} of cast) root.getObjectByName('翼の保持索')?.removeFromParent();
    casts.set(crew,cast);
    salute ??= recordSalute();
  }
  function show(crew, shot) {
    if (!shot) {
      active = interrupted = false;
      return;
    }
    active = true;
    if (interrupted || reduceMotion.matches) return;
    const { seconds, wing } = shot;
    position.copy(camera.position);
    up.copy(camera.up);
    rotation.copy(camera.quaternion);
    const { fov, near } = camera;
    camera.up.set(0, 1, 0);
    camera.near = .07;
    let restorePose;
    if (wing) {
      const side = wing === 'left' ? -1 : 1;
      const actor=crew.members[side+1];
      const { head, root, torso, arms } = actor;
      const shirt=torso.morphTargetInfluences?.slice();
      chestRotation.copy(torso.quaternion);
      preserveArms(arms,false);
      headRotation.copy(head.quaternion);
      const weights = head.morphTargetInfluences?.slice();
      const listen = smoothstep(seconds,.07,side<0?.43:.53)*(1-smoothstep(seconds,1.25,1.55));
      head.rotation.y += side * .48 * listen;
      head.rotation.z -= side * .085 * listen;
      const reply = shot.answer ?? -1;
      const quick=side<0;
      const call = smoothstep(reply,0,quick?.063:.108)*(1-smoothstep(reply,quick?.22:.27,quick?.35:.44));
      const anticipation = smoothstep(seconds,.72,1.01);
      const inhale = Math.sin(Math.PI*smoothstep(seconds,.51,1.06))**2;
      const rebound = Math.sin(Math.PI*smoothstep(reply,.24,.52))**2;
      // Weight follows the eyes. Resolve both arms to the original grips,
      // then restore the exact pre-shot rig before advancing the launch.
      torso.rotation.y += side*.117*listen;
      torso.rotation.x += .055*inhale-.063*call;
      torso.rotation.z -= side*.036*anticipation;
      torso.updateMatrix();
      for(const arm of arms){
        reachHand(arm,torso,hand.copy(arm.end.position));
        arm.end.quaternion.copy(joints[arm.sign<0?2:5].rotation);
        const squeeze=smoothstep(seconds,.42,.82)*(1-smoothstep(reply,.21,.51));
        grasp(arm,actor.line ? .91+.06*squeeze : .058+.044*squeeze,.31-.20*squeeze,0,.15*call);
      }
      drape(actor,seconds,0,.68*inhale-.28*call);
      head.rotation.x += .075*inhale+(quick?.105:.041)*rebound-.084*call;
      head.rotation.y -= side*.064*rebound;
      head.rotation.z += (quick?.038:.148)*side*call;
      head.rotation.x += .055*smoothstep(seconds,.49,.87)*(1-anticipation);
      const blink = 1-smoothstep(Math.abs(seconds-(side<0?.58:.39)),.014,.085);
      const mood = -.18+(quick?.39:.54)*anticipation+.62*smoothstep(reply,0,.084);
      if(weights?.length>4)head.morphTargetInfluences[4]=.62*call-.46*rebound+.15*Math.sin(seconds*8);
      expression(head,-side*smoothstep(seconds,.02,.18)*(1-.62*anticipation),mood,blink,call);
      head.getWorldPosition(aim);
      // Stay above the spar. On QX the crew are close to the pod.
      const inset = actor.line ? -.56 : Math.abs(root.position.x) < 1.2 ? .06 : .56;
      normal.set(-side * inset, actor.line ? .14 : .12, -1.23).transformDirection(root.matrixWorld);
      const dolly = smoothstep(seconds,0,1.45);
      camera.position.copy(aim).addScaledVector(normal, 1.52 - .19*dolly);
      camera.position.x += side*.096*(1-dolly);
      aim.y += actor.line ? -.068 : camera.aspect < 1 ? -.018 : .034;
      camera.lookAt(aim);
      camera.fov = radToDeg(2 * Math.atan(Math.max(actor.line ? .142 : .31, .252 / camera.aspect)));
      restorePose = () => {
        torso.quaternion.copy(chestRotation);
        torso.updateMatrix();
        preserveArms(arms,true);
        if(shirt)torso.morphTargetInfluences=shirt;
        head.quaternion.copy(headRotation);
        if (weights) head.morphTargetInfluences = weights;
      };
    } else {
      prepare(crew);
      const cast = casts.get(crew);
      const lead = shot.variant===2 ? -1 : 1;
      // Solve the middle runner first so either teammate can target the
      // shoulder on this frame, including after an out-of-order seek.
      for (const i of castOrder) react(cast[i],shot,cast[1],lead);
      for (const actor of cast) crew.group.add(actor.root);
      for (const { root } of crew.members) root.visible = false;
      const paper = (shot.highlight || shot.perfect || shot.official) && shot.success ? salute(crew.group,seconds) : null;
      const height = deckHeight(4.8) + 1.45;
      const move = smoothstep(seconds,0,2.3);
      const beat = shot.success ? 1 : 1.48;
      const contact = 1-smoothstep(Math.abs(seconds-beat),.035,.5);
      const focus = lead*(shot.success ? -.083 : .085) * (smoothstep(seconds,.38,1.42)+.53*contact);
      const distance = 3.48 - (shot.highlight ? .67 : .44) * move;
      const opening = shot.lead ? 1-smoothstep(seconds,shot.lead-.47,shot.lead+.04) : 0;
      const half = Math.max(1.34, 1.48 / camera.aspect)*(1.047-.057*move-.19*opening);
      crew.group.localToWorld(camera.position.set(lead*(.27-.4*move), height+.073*(1-move), 4.8 - distance));
      camera.lookAt(crew.group.localToWorld(aim.set(focus, height+(shot.success?.038:-.049)*contact, 4.8)));
      camera.fov = radToDeg(2 * Math.atan(half / distance));
      restorePose = () => {
        paper?.removeFromParent();
        for (const { root } of cast) root.removeFromParent();
        for (const { root } of crew.members) root.visible = true;
      };
    }
    camera.updateProjectionMatrix();
    // Place faces above the result board without tilting the horizon.
    if (!wing) {
      const reveal = shot.lead ? smoothstep(seconds,shot.lead-.47,shot.lead+.04) : 1;
      camera.projectionMatrix.elements[9] -= .095+.335*reveal;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    camera.updateMatrixWorld();
    return () => {
      restorePose();
      camera.position.copy(position);
      camera.quaternion.copy(rotation);
      camera.up.copy(up);
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
  }
  return { show, interrupt, prepare };
}
