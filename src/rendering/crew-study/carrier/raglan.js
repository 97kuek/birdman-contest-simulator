import * as T from 'three';
import {jerseyData} from './jersey-data.js';
import {batch,ellipsoid,color,mix,step,abs,bell} from './mesh.js';
import {surface} from '../surface.js';


// Vertices in both palettes along the armhole have identical position,
// normal and colour. Keep that edge completely on the chest bone.
export function raglan(person,far){
  const {sea,navy,mint,shade,skin,waist,shoulder,girth}=person;
  const data=jerseyData[Number(far)],base=new T.BufferGeometry();
  const points=data.p.map(n=>n*.00001);
  for(let i=0;i<points.length;i+=3){
    const x=points[i],y=points[i+1],z=points[i+2],side=abs(x);
    const sleeve=step(side,.174,.247);
    const fit=mix(waist,shoulder,step(y,.11,.375))*(1-sleeve)+sleeve;
    const crease=.005*bell((y-.12-.35*x)/.023)-.003*bell((y-.087-.35*x)/.019);
    points[i]*=fit+crease;
    points[i+1]+=(y-.45)*sleeve*(girth-1);
    points[i+2]=z*(mix(.55+.45*fit,girth,sleeve)+crease*6);
  }
  base.setAttribute('position',new T.Float32BufferAttribute(points,3));
  base.setIndex(data.i);
  base.computeVertexNormals();
  const parts=[[],[],[]];
  for(let i=0;i<data.i.length;i+=3){
    const tri=data.i.slice(i,i+3);
    const edge=tri.find(j=>Math.abs(data.p[j*3])>20500);
    parts[edge==null?0:data.p[3*edge]>0?2:1].push(...tri);
  }
  return parts.map((ids,index)=>{
    const s=[0,-1,1][index],map=new Map(),pos=[],norm=[],bones=[],weights=[];
    const g=new T.BufferGeometry(),{add,finish}=batch();
    g.setIndex(ids.map(j=>{
      if(!map.has(j)){
        map.set(j,map.size);
        pos.push(...points.slice(3*j,3*j+3));
        norm.push(...base.attributes.normal.array.subarray(3*j,3*j+3));
        const w=step(abs(data.p[3*j]),20500,29200);
        weights.push(1-w,w,0,0);bones.push(0,1,0,0);
      }
      return map.get(j);
    }));
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(norm,3));
    add(g,(x,y,z)=>{
      const a=abs(x);
      if(a>.35)return color(mint);
      if(a>.332)return color(navy);
      return color(shade).lerp(color(sea),step(y+.36*x,.01,.30));
    });
    // Interpolate pattern coordinates across the shared rest pose. The
    // ink then follows cloth deformation without stepping at each vertex.
    const uv=g.attributes.finishData;
    for(let i=0;i<uv.count;i++)uv.setXYZ(i,pos[3*i],pos[3*i+1],1.25);
    if(!s){
      add(ellipsoid(0,.522,0,.066,.126,.064,far?8:14),(x,y)=>color(skin).multiplyScalar(.68+.32*step(y,.495,.58)),surface.skin);
      add(ellipsoid(0,-.028,.001,.183*waist,.118,.122,far?8:14),navy);
      return finish();
    }
    const part=finish();
    part.translate(-s*.186,-.45,0).rotateZ(-s*Math.PI/2);
    part.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
    part.setAttribute('skinIndex',new T.Uint16BufferAttribute(bones,4));
    return part;
  });
}

export function sleeveRest(s){
  return new T.Matrix4().makeRotationZ(s*Math.PI/2).setPosition(.186*s,.45,0);
}
