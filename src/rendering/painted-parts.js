import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

const vec=([x,y,z])=>new T.Vector3(x,y,z);

// Fuse trim and fittings in a single mesh. Paint is in linear light, including
// the soft occlusion underneath overhangs. No per-fitting material or draw.
export function paintedParts() {
  const parts=[];
  let vertices=0;
  function paint(geo,tint,x=0,y=0,z=0){
    // Vertex paint is the only colour source, even for unwrapped primitives.
    geo.deleteAttribute('uv');
    geo.translate(x,y,z);
    const {position:p,normal:n}=geo.attributes, c=new T.Color();
    const rgb=new T.BufferAttribute(new Float32Array(3*p.count),3);
    for(let i=0;i<p.count;i++){
      c.setHex(typeof tint==='function'?tint(p.getX(i),p.getY(i),p.getZ(i)):tint);
      c.multiplyScalar(.87+.13*n.getY(i));
      rgb.setXYZ(i,c.r,c.g,c.b);
    }
    geo.setAttribute('color',rgb);
    if(!geo.index) geo.setIndex(Array.from({length:p.count},(_,i)=>i));
    parts.push(geo);
    vertices+=p.count;
  }
  const oval=(tint,x,y,z,a,b,c,n=8)=>paint(new T.SphereGeometry(1,n,Math.max(5,n/2)).scale(a,b,c),tint,x,y,z);
  const line=(tint,r,points,n=10,closed=false,around=6)=>paint(new T.TubeGeometry(
    new T.CatmullRomCurve3(points.map(vec),closed),n,r,around,closed),tint);
  const box=(tint,x,y,z,a,b,c,r=0)=>paint(r?new RoundedBoxGeometry(a,b,c,1,r):new T.BoxGeometry(a,b,c),tint,x,y,z);
  function finish(){
    const result=mergeGeometries(parts);
    for(const p of parts) p.dispose();
    return result;
  }
  return {paint,line,box,oval,finish,get vertices(){return vertices;}};
}
