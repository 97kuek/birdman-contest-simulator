import { BufferGeometry, Float32BufferAttribute, Triangle, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finishGlazing, finishShell } from './cabin-finish.js';

// The exported moulds end in two small open ovals. Close them using only
// rim vertices so the longitudinal water stations and contact hull stay put.
function closeEnds(geometry) {
  geometry.computeBoundingBox();
  const {min,max}=geometry.boundingBox, p=geometry.attributes.position;
  const indices=Array.from(geometry.index.array);
  for(const z of [min.z,max.z]) {
    const ring=[];
    for(let i=0;i<p.count;i++)if(p.getZ(i)===z)ring.push(i);
    const y=ring.reduce((sum,i)=>sum+p.getY(i),0)/ring.length;
    const angle=i=>Math.atan2(p.getY(i)-y,p.getX(i));
    ring.sort((a,b)=>angle(a)-angle(b));
    if(z===min.z)ring.reverse();
    const edge=ring.filter((k,i)=>!i || Math.abs(angle(k)-angle(ring[i-1]))>1e-5);
    for(let i=2;i<edge.length;i++)indices.push(edge[0],edge[i-1],edge[i]);
  }
  geometry.setIndex(indices);
}

let shell;
export function fitRenShell(root) {
  const [first,...rest]=root.getObjectsByProperty('name','foam-fairing');
  if(!shell) {
    shell=mergeGeometries([first,...rest].map(m=>m.geometry));
    closeEnds(shell);
    finishShell(shell);
  }
  rest.forEach(part=>part.removeFromParent());
  first.geometry=shell;
  first.material=first.material.clone();
  first.material.vertexColors=true;
  first.material.roughness=.49;
  const glass=root.getObjectByName('windshield');
  glass.material=glass.material.clone();
  glass.geometry=glass.geometry.clone();
  finishGlazing(glass);
  return shell;
}

function clip(points,distance) {
  const result=[];
  let a=points.at(-1);
  for(const b of points) {
    const start=distance(a), end=distance(b);
    if(start*end<0)result.push(a.clone().lerp(b,start/(start-end)));
    if(end>=0)result.push(b);
    a=b;
  }
  return result;
}

// Cut the film against each actual triangle of the cowl. A ribbon between
// frame stations cut through the bulbous side at the upsweep near the tail.
function film(geometry,rows) {
  const pos=[], normals=[], indices=[];
  const bary=new Vector3(), normal=new Vector3();
  for(const row of rows)row[0]=Math.fround(row[0]);
  const p=geometry.attributes.position, t=geometry.index.array;
  for(let i=0;i<t.length;i+=3) {
    const face=[0,1,2].map(k=>new Vector3().fromBufferAttribute(p,t[i+k]));
    const side=Math.sign(face[0].x);
    if(face.some(v=>v.x*side<.045))continue;
    for(let j=1;j<rows.length;j++) {
      const [z0,y0,w0]=rows[j-1], [z1,y1,w1]=rows[j];
      if(face.every(v=>v.z<=z0)||face.every(v=>v.z>=z1))continue;
      let polygon=clip(clip(face,v=>v.z-z0),v=>z1-v.z);
      for(const s of [-1,1])polygon=clip(polygon,v=>
        w0+s*(y0-v.y)+(w1-w0+s*(y1-y0))*(v.z-z0)/(z1-z0));
      if(polygon.length<3)continue;
      const start=pos.length/3;
      for(const v of polygon) {
        pos.push(v.x+side*.0016,v.y,v.z);
        Triangle.getBarycoord(v,...face,bary);
        Triangle.getInterpolatedAttribute(geometry.attributes.normal,t[i],t[i+1],t[i+2],bary,normal);
        normals.push(...normal.normalize().toArray());
      }
      for(let k=2;k<polygon.length;k++)indices.push(start,start+k-1,start+k);
    }
  }
  const out=new BufferGeometry();
  out.setAttribute('position',new Float32BufferAttribute(pos,3));
  out.setAttribute('normal',new Float32BufferAttribute(normals,3));
  out.setIndex(indices);
  return out;
}

function surface(rows) {
  const positions=[], indices=[], stride=rows[0].length;
  for(const row of rows)for(const p of row) {
    positions.push(...p);
    const k=positions.length/3-1;
    if(k>=stride && k%stride)indices.push(k-stride-1,k-stride,k-1,k-1,k-stride,k);
  }
  const shape=new BufferGeometry();
  shape.setAttribute('position',new Float32BufferAttribute(positions,3));
  shape.setIndex(indices);
  shape.computeVertexNormals();
  return shape;
}

// Two submerged inlets in the Windnauts nose photograph. Form a shallow
// rolled lip and a shaded ramp opening into the aft wall of each duct.
function inlet(paint,side) {
  // [aft, half width, centre, height, angular half span, rim lift]
  const rows=[
    [-1.503,.12775,.07886,.14277,.016,.003],
    [-1.458,.1615,.08659,.18566,.063,.005],
    [-1.38,.22,.10,.26,.124,.011],
    [-1.338,.2284,.1069,.2771,.142,.019],
    [-1.309,.2342,.11166,.28891,.139,.021],
    [-1.265,.243,.1189,.3068,.123,.002],
  ].map(([z,w,y,h,span,lift])=>
    (s,rise=lift)=>{
      const angle=.695+s*side*span;
      return [side*(w+rise)*Math.cos(angle),y+(h+rise)*Math.sin(angle),z];
    });
  const ramp=rows.slice(0,-1).map(p=>[p(-1.28,.001),p(-1.05),p(-.86,.004),p(0,.004),p(.86,.004),p(1.05),p(1.28,.001)]);
  const hood=rows.slice(-2).map(p=>[p(-1.28,.001),p(-1.05),p(-.86),p(0),p(.86),p(1.05),p(1.28,.001)]);
  paint(surface(ramp),(x,y,z)=>z< -1.4?0xf1f3e8:0xc8d9d7);
  paint(surface(hood),0xeff4eb);
  paint(surface([ramp.at(-1).slice(2,5),hood[0].slice(2,5)]),0x18364a);
}

export function cowlDetail(paint,geometry) {
  for(const side of [-1,1])inlet(paint,side);
  const swoop=[[-1.38,.074,.001],[-1.03,.101,.018],[-.68,.11,.03],
    [-.30,.129,.037],[.05,.146,.044],[.45,.156,.045],[.60,.181,.042],
    [.71,.222,.037],[.82,.30,.033],[.95,.41,.03],[1.20,.544,.01],[1.36,.648,.001]];
  paint(film(geometry,swoop),0xce3840);
  paint(film(geometry,swoop.slice(2,-1).map(([z,c,w])=>[z,c+w*1.60,w*.30])),0xf9af37);
}
