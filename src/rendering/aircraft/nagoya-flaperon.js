import {
  DataTexture, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace,
} from 'three';
import { flaperon, flaperonDegrees } from '../../domain/flaperon.js';
import { halfSpan, renWingChord, renSparHeight } from '../../domain/ren-wing.js';
import { RADIANS_PER_DEGREE } from '../../domain/units.js';

// Distances in the reference mesh, ahead of the span scale. Snap the
// inboard and outboard cuts to the nearest ribs (less than 6 mm away).
const hinge=.62-flaperon.chord;
const starts=flaperon.inner*halfSpan, ends=flaperon.outer*halfSpan;
const moving=x=>x>=starts-.01 && x<=ends+.01;
const fromHinge=(p,i)=>p.getZ(i)-hinge*renWingChord(p.getX(i));

// The two adjacent fixed panels must not stretch with the flap. The inner
// edge is already a separate mesh. Split the outer edge at the final rib,
// retaining the authored normal, bend, twist, and fold targets on both lips.
function separateTip(g) {
  const p=g.attributes.position, index=g.index;
  const cut=new Map();
  for(let i=0;i<index.count;i+=3) {
    const a=index.getX(i), b=index.getX(i+1), c=index.getX(i+2);
    if(Math.abs(p.getX(a)+p.getX(b)+p.getX(c))/3<=ends)continue;
    for(let j=i;j<i+3;j++) {
      const v=index.getX(j);
      if(!moving(Math.abs(p.getX(v))) || fromHinge(p,v)<=0)continue;
      if(!cut.has(v))cut.set(v,p.count+cut.size);
      index.setX(j,cut.get(v));
    }
  }
  if(!cut.size)return;
  const extend=source=>{
    const values=new Float32Array((source.count+cut.size)*3);
    values.set(source.array);
    for(const [i,j] of cut)values.copyWithin(3*j,3*i,3*i+3);
    const attr=new Float32BufferAttribute(values,3);
    attr.name=source.name;
    return attr;
  };
  for(const key of ['position','normal']){
    g.setAttribute(key,extend(g.attributes[key]));
    g.morphAttributes[key]=g.morphAttributes[key].map(extend);
  }
}

// Hinge tape, dark joint, end seams and pale inspection tabs. One small
// texture shared across both wings, no extra translucent meshes or draws.
let filmMap;
function hingeTape() {
  if(filmMap)return filmMap;
  const w=512,h=96, pixels=new Uint8Array(w*h*4);
  const clear=[245,254,255,79], panel=[204,236,244,135], gap=[48,85,102,246], tape=[255,252,235,235];
  for(let i=0;i<w;i++)for(let j=0;j<h;j++){
    const edge=Math.min(i,w-i-1);
    const joint=j-48;
    const tab=i%62<3 && Math.abs(joint)<9;
    const tint=edge<2 ? clear : edge<4 && joint>=0 || Math.abs(joint)<2 ? gap
      : tab || joint===-2 || joint===2 ? tape : joint>0 ? panel : clear;
    pixels.set(tint,(j*w+i)*4);
  }
  filmMap=new DataTexture(pixels,w,h);
  filmMap.colorSpace=SRGBColorSpace;
  filmMap.generateMipmaps=true;
  filmMap.minFilter=LinearMipmapLinearFilter;
  filmMap.magFilter=LinearFilter;
  filmMap.needsUpdate=true;
  return filmMap;
}

function articulate(mesh) {
  const g=mesh.geometry;
  // fitCantilever has already isolated this geometry from the Ren mesh.
  if(g.morphAttributes.position[4])return true;
  const film=mesh.material.name==='film';
  const original=g.attributes.position.count;
  const arm=i=>Math.abs(g.attributes.position.getX(i));
  if(film) {
    const first=arm(0),last=arm(original-1);
    if(Math.max(first,last)<starts+.01)return false;
    if(Math.max(first,last)>ends)separateTip(g);
  }
  const {position:p,normal:n}=g.attributes;
  const uv=film && new Float32BufferAttribute(new Float32Array(p.count*2),2);
  let sin,cos,ns,nc;
  for(let i=0;i<p.count;i++){
    const x=arm(i), chord=renWingChord(x), dz=fromHinge(p,i);
    if(uv)uv.setXY(i,(2.5+507*(x-starts)/(ends-starts))/512,.5+dz/(chord*.5));
    if(i>=original || !moving(x) || dz<=0)continue;
    if(!sin) {
      const field=()=>new Float32BufferAttribute(new Float32Array(p.count*3),3);
      sin=field();cos=field();ns=field();nc=field();
    }
    // Centre the hinge between the upper and lower skins. The two
    // relative targets implement a rigid rotation, including the normals.
    const dy=p.getY(i)-renSparHeight(x)-chord*(.012+.005*(x-starts)/(ends-starts));
    sin.setXYZ(i,0,-dz,dy);
    cos.setXYZ(i,0,dy,dz);
    ns.setXYZ(i,0,-n.getZ(i),n.getY(i));
    nc.setXYZ(i,0,n.getY(i),n.getZ(i));
  }
  if(!sin)return false;
  if(uv)g.setAttribute('uv',uv);
  sin.name='flaperonSin';cos.name='flaperonCos';
  g.morphAttributes.position.push(sin,cos);
  g.morphAttributes.normal.push(ns,nc);
  return true;
}

export function bindFlaperons(wing) {
  const left=[], right=[];
  let film;
  wing.traverse(mesh=>{
    if(!mesh.isMesh || !mesh.userData.wingSide || !articulate(mesh))return;
    if(mesh.material.name==='film') {
      film??=Object.assign(mesh.material.clone(),{map:hingeTape(),opacity:1});
      mesh.material=film;
    }
    mesh.updateMorphTargets();
    (mesh.userData.wingSide===1?right:left).push(mesh.morphTargetInfluences);
  });
  function deflect(parts,degrees) {
    const rad=degrees*RADIANS_PER_DEGREE;
    const s=Math.sin(rad), c=Math.cos(rad)-1;
    for(const weights of parts) { weights[4]=s; weights[5]=c; }
  }
  return ({rudderDeg,speed})=>{
    deflect(left,flaperonDegrees(rudderDeg,-1,speed));
    deflect(right,flaperonDegrees(rudderDeg,1,speed));
  };
}
