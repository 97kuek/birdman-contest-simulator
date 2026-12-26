import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surface } from '../surface.js';

export const {sin,cos,PI,exp,abs,pow}=Math;
export const {smoothstep:step,lerp:mix,clamp}=T.MathUtils;
export const tau=2*PI,vec=(...xyz)=>new T.Vector3(...xyz);
export const bell=(v)=>exp(-v*v);
export const color=c=>new T.Color(c);

export function readAthlete(buffer) {
  const data=new DataView(buffer);
  let offset=0;
  function read(){
    const n=data.getUint16(offset,true),m=data.getUint16(offset+2,true);
    offset+=4;
    const vertices=[];
    for(let i=0;i<n;i++,offset+=6)vertices.push([0,2,4].map(j=>data.getInt16(offset+j,true)*.0001));
    const indices=Array.from(new Uint16Array(buffer,offset,m*3));offset+=6*m;
    return {vertices,indices};
  }
  const base={arm:read(),leg:read(),head:read().vertices,chest:read().vertices};
  if(offset<buffer.byteLength)base.far={arm:read(),leg:read()};
  return base;
}

// Rings are closed at the seam. Open patches use both end columns.
export function grid(columns,rows,sample,closed=true,reverse=false) {
  const pos=[],uv=[],indices=[],n=columns+Number(!closed);
  for(let j=0;j<=rows;j++)for(let i=0;i<n;i++){
    const u=i/columns,v=j/rows,k=i+j*n,l=(i+1)%n+j*n;
    pos.push(...sample(u,v,i,j));
    uv.push(u,v);
    if(j && i<columns)indices.push(k-n,l-n,k,k,l-n,l);
  }
  const g=new T.BufferGeometry();
  g.setIndex(reverse?indices.reverse():indices);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

export function ellipsoid(x,y,z,w,h,d,n=20) {
  return new T.SphereGeometry(1,n,n/2).scale(w,h,d).translate(x,y,z);
}
export function piping(points,r,sides=8) {
  return new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>vec(...p))),Math.max(16,points.length-1),r,sides);
}

export function batch(){
  const parts=[];
  let count=0;
  function add(g,paint,kind=surface.knit){
    const {position:p,uv}=g.attributes, rgb=[], finish=[];
    const constant=typeof paint==='function'?null:color(paint);
    for(let i=0;i<p.count;i++){
      const [x,y,z]=[p.getX(i),p.getY(i),p.getZ(i)];
      const u=uv?.getX(i)??x,v=uv?.getY(i)??y;
      const c=constant??paint(x,y,z,u,v);
      rgb.push(c.r,c.g,c.b);
      finish.push(kind===surface.hair?u*.88:(x+z*.21)*6,kind===surface.hair?v:y*5,kind);
    }
    g.deleteAttribute('uv');
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
    g.setAttribute('finishData',new T.Float32BufferAttribute(finish,3));
    parts.push(g);
    const start=count;count+=p.count;
    return [start,count];
  }
  return {add,finish:()=>mergeGeometries(parts)};
}
