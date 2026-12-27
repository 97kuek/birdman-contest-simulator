import * as T from 'three';
import { crewFinish,surface } from '../surface.js';
import { tailor } from '../fabric.js';
import { batch,grid,ellipsoid,color,mix,step,sin,cos,PI,tau,bell } from './mesh.js';
import { wideBody } from './wide.js';
import { fingers,fingerTargets } from '../hands.js';
import { profile } from './profiles.js';
import { portrait } from './portrait.js';

import {raglan,sleeveRest} from './raglan.js';
const white='#fffdf3';

function shorts(s,{sea,navy,mint,girth},far){
  const {add,finish}=batch(),steps=far?10:18;
  function leg(a,y){
    const t=step(y,-.249,-.018);
    const r=(.083+.021*t+.004*sin(6*a+8*y)*(1-t))*mix(1,girth,.6);
    return [-sin(a)*r-s*.014*t,y,-cos(a)*r*1.14];
  }
  for(const [low,high,c,n] of [[-.25,-.24,mint,1],[-.24,-.219,sea,1],[-.219,.016,navy,far?5:12]]){
    add(grid(steps,n,(u,v)=>leg(tau*u,mix(low,high,v))),c);
  }
  return finish();
}

// Axial stations in mm. Closed hoops around the bend have matching vertex
// counts and normals on both sides. The sleeve and wrist tape overlap the
// tapered ends; there is no cut edge through the exposed forearm.
const armSections=[
  [608,14,13],[598,26,25],[578,33,31],[532,34,32],[512,36,34],
  [474,40,37],[434,44,40],[395,46,42],[368,45,42],[345,44,41],
  [329,43,41],[315,43,41],[301,44,42],[285,46,43],[262,49,46],
  [233,52,48],[206,54,50],[175,54,51],[145,53,50],[107,49,46],
];
const distantSections=armSections.filter((_,i)=>[0,2,3,6,8,11,14,16,19].includes(i));
function armSurface(s,girth,far) {
  const rows=far?distantSections:armSections;
  return grid(far?8:16,rows.length-1,(u,v,i,j)=>{
    const [y,w,d]=rows[j],a=tau*u;
    const fit=mix(girth,1,step(y,315,520))*.001;
    const muscle=bell((y-402)/72);
    return [-sin(a)*fit*w+s*.003*muscle,-y*.001,-cos(a)*fit*d];
  });
}

function legSurface(source,s,girth) {
  const g=new T.BufferGeometry(),positions=[];
  for(const [x,y,z] of source.vertices){
    const along=y>.5424?(.9712-y)/.4288*.415:.415+(.5424-y)/.4559*.415;
    const scale=mix(girth,1,step(along,.42,.65));
    positions.push(s*(x-.106-.017*step(along,.2,.45))*.80*scale,-along,(z-.03-.058*step(along,.38,.665))*.81*scale);
  }
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setIndex(s<0?[...source.indices].reverse():source.indices);
  g.computeVertexNormals();
  return g;
}

function limbGeometry(source,s,arm,person,far){
  const {sea,navy,mint,girth,skin}=person;
  const length=arm?.315:.415;
  const g=arm?armSurface(s,girth,far):legSurface(source,s,girth);
  const {add,finish}=batch();
  add(g,(x,y)=>color(skin).multiplyScalar(.87+.13*step(-y,arm?.195:.26,arm?.24:.32)),surface.skin);
  const wrap=(y0,y1,w,c)=>{
    add(grid(far?9:14,far?1:2,(u,v)=>{
      const a=tau*u,r=w*(.96+.04*sin(v*PI));
      return [-r*sin(a),mix(y0,y1,v),-r*cos(a)];
    }),c);
  };
  if(arm){
    wrap(-.59,-.519,.041,navy);
    wrap(-.57,-.563,.042,mint);
    if(!far)wrap(-.537,-.525,.042,white);
  } else {
    wrap(-.842,-.64,.057,white);
    wrap(-.666,-.658,.058,sea);
    if(!far)wrap(-.683,-.676,.058,navy);
  }
  const result=finish(),weights=[],bones=[];
  const p=result.attributes.position;
  for(let i=0;i<p.count;i++){
    const offset=-p.getY(i)-length;
    if(arm) {
      // Ease out from the middle frame. A flat weight near the hinge
      // pushes the whole bend into the biceps and folds its inside faces.
      // The sleeve and wrist stay fully attached to their own bones.
      const t=Math.min(1,Math.abs(offset)/.14);
      const rigid=t*(1.4-.4*t);
      weights.push(offset<0?rigid:0,offset>=0?rigid:0,1-rigid,0);
      bones.push(0,1,2,0);
      continue;
    }
    const radius=.123;
    const mid=.88*(1-step(Math.abs(offset),0,radius));
    const w=step(offset,-radius,radius);
    weights.push((1-w)*(1-mid),w*(1-mid),mid,0);bones.push(0,1,2,0);
  }
  result.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  result.setAttribute('skinIndex',new T.Uint16BufferAttribute(bones,4));
  return result;
}

// A middle frame at the elbow/knee preserves the outer radius even when
// the two segment rotations are nearly opposite. Resolve per copy so the
// launch, close-up and replay never share a moving skeleton.
const identity=new T.Quaternion();
class Bend extends T.Object3D {
  updateMatrix(){
    const lower=this.parent;
    if(lower?.parent){
      this.upper??=lower.parent.getObjectByName(lower.name.replace('Lower','Upper'));
      this.quaternion.copy(lower.quaternion).invert().multiply(this.upper.quaternion).slerp(identity,.5);
    }
    super.updateMatrix();
  }
}

class Limb extends T.SkinnedMesh {
  updateMatrixWorld(force){
    if(!this.bound && this.parent) {
      const sleeve=this.name.endsWith('ArmUpper');
      const parent=this.parent.getObjectByName(sleeve?'Torso':this.name.replace('Lower','Upper'));
      const base=new T.Matrix4(),rest=new T.Matrix4();
      if(sleeve)base.copy(sleeveRest(this.name.startsWith('L_')?-1:1));
      else rest.makeTranslation(0,this.name.includes('Arm')?.315:.415,0);
      const joints=[parent,this],inverse=[base,rest];
      if(!sleeve){
        joints.push(this.getObjectByName('Bend'));
        inverse.push(rest);
      }
      this.bind(new T.Skeleton(joints,inverse),new T.Matrix4());
      this.bound=true;
    }
    super.updateMatrixWorld(force);
  }
}

function hand(s,{skin},far){
  const {add,finish}=batch();
  add(ellipsoid(0,0,-.021,.044,.025,.051,far?8:12),skin,surface.skin);
  if(far){
    add(ellipsoid(-s*.036,-.008,-.056,.016,.014,.039,8),skin,surface.skin);
    for(let i=0;i<4;i++)add(ellipsoid((i-1.5)*.019,-.005,-.074,.011,.011,.045-i*.002,6),skin,surface.skin);
  }else{
    add(ellipsoid(-s*.018,-.006,-.021,.025,.019,.036,10),skin,surface.skin);
    const digits=fingers(s);
    digits.deleteAttribute('shade');
    add(digits,skin,surface.skin);
  }
  const result=finish();
  if(!far)fingerTargets(result,s);
  return result;
}

function shoe(s,{navy,sea,mint},far){
  const {add,finish}=batch();
  // Match the runner's heel (+74.24 mm) and toe (-154.24 mm) pivots
  // after the final depth scale, including on the ten-sided shoe.
  const points=[[-.078,.063,.11424/.94,-.04/.94],[-.068,.076,.147,-.047],[-.049,.078,.15,-.046],
    [-.021,.076,.145,-.045],[.012,.068,.116,-.021],[.042,.061,.084,.004],[.054,.026,.048,0]];
  add(grid(far?10:16,6,(u,v,i,j)=>{
    const [y,w,d,z]=points[j];
    return [-sin(u*tau)*w,y,z-d*cos(u*tau)];
  }),(x,y)=>color(y<-.067?navy:y>.041?sea:white));
  // Close the tread flush with the heel/toe plane used by placeFoot.
  add(ellipsoid(0,-.073,-.046,.068,.005,.135,far?8:12),navy);
  add(ellipsoid(s*.066,-.021,-.029,.014,.026,.068,far?6:10),sea);
  if(!far){
    add(ellipsoid(0,.01,.077,.049,.03,.022,10),mint);
    add(ellipsoid(0,.016,-.099,.042,.016,.065,12),navy);
    for(let j=0;j<3;j++)add(ellipsoid(0,.033-j*.006,-.074-j*.022,.034,.003,.004,8),white);
  }
  return finish().scale(.87,1,.94);
}

export function athlete(base,person=profile(2),far=false,head=portrait(base,person,far)) {
  const source=far && person.slot!==4 && base.far || base;
  const [chest,left,right]=raglan(person,far);
  const kit=new Map([['Head',head],['Torso',chest]]);
  for(const [prefix,s] of [['L_',-1],['R_',1]])for(const part of ['Arm','Leg']){
    const arm=part==='Arm';
    kit.set(prefix+part+'Upper',arm?(s<0?left:right):shorts(s,person,far));
    kit.set(prefix+part+'Lower',limbGeometry(source.leg,s,arm,person,far));
    kit.set(prefix+part+'End',arm?hand(s,person,far):shoe(s,person,far));
  }
  const bindWide=far?wideBody(kit):null;
  if(far)kit.clear();
  else tailor(kit);
  return function fit(actor){
    const visible=far?[actor.head]:[actor.head,actor.torso,...actor.arms.map(a=>a.end),...actor.legs.flatMap(a=>[a.upper,a.end])];
    for(const joint of visible){
      joint.geometry=far?head:kit.get(joint.name);
      joint.material=crewFinish;
      joint.updateMorphTargets();
    }
    if(!far)for(const limb of [...actor.arms,...actor.legs])for(const key of actor.arms.includes(limb)?['upper','lower']:['lower']){
      const prior=limb[key];
      const smooth=new Limb(kit.get(prior.name),crewFinish);
      smooth.name=prior.name;
      smooth.position.copy(prior.position);
      smooth.quaternion.copy(prior.quaternion);
      smooth.castShadow=true;smooth.receiveShadow=true;smooth.frustumCulled=false;
      const root=actor.root;
      root.remove(prior);root.add(smooth);
      limb[key]=smooth;
    }
    for(const {lower} of [...actor.arms,...actor.legs]){
      const bend=new Bend();
      bend.name='Bend';
      lower.add(bend);
    }
    if(far)bindWide(actor);
    actor.head.position.y=far?.668:.687;
    actor.head.scale.setScalar(person.slot>=2 && person.slot<10?.905:.922);
    actor.root.userData.crewSlot=person.slot;
    actor.root.userData.crewDetail=far?'wide':'near';

    return actor;
  };
}
