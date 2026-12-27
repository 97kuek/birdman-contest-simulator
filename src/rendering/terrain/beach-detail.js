import {BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial} from 'three';
import { addShoreDetail } from './scenery-lod.js';

// Metres in the same beach frame as the shelters. Keep the approach to the
// launch deck open. Bake shading into one indexed batch, never a draw per tuft.
export function beachDetail(group,ground,angle,shade,compact) {
  let seed=1741;
  const random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  const xyz=[],colors=[],indices=[],tint=new Color();
  const c=Math.cos(angle),s=Math.sin(angle);
  function point(x,y,z,colour,light) {
    tint.setHex(colour).multiplyScalar(light);
    colors.push(tint.r,tint.g,tint.b);
    xyz.push(x,y,z);
    return xyz.length/3-1;
  }
  function join(a,b,n) {
    for(let i=0;i<n;i++){
      const j=(i+1)%n;
      indices.push(a+i,b+i,b+j,a+i,b+j,a+j);
    }
  }
  // Three uneven horizontal rings and a sunlit crown. Share vertices
  // between the lit and shaded sides to keep the dune plants soft.
  function mound(x,y,z,r,h,paint) {
    const n=compact?5:7, start=xyz.length/3, phase=random()*6.28;
    for(const [dy,width,value] of [[-.18,.66,.32],[.31,1,.68],[.78,.72,.92]]){
      for(let j=0;j<n;j++){
        const a=phase+j*2*Math.PI/n, radius=r*width*(.87+random()*.23);
        point(x+Math.cos(a)*radius,y+h*(dy+random()*.1),z+Math.sin(a)*radius,paint,
          value*(1-.24*Math.cos(a)+.05*random()));
      }
    }
    join(start,start+n,n);
    join(start+n,start+2*n,n);
    const top=point(x-r*.08,y+h,z,paint,1.19);
    for(let j=0;j<n;j++)indices.push(top,start+2*n+j,start+2*n+(j+1)%n);
  }
  // Break up the long strip of sand between the pine roots and the tents.
  const greens=[0x57814c,0x88a94c,0x728f43,0x3f7652,0x9fae55];
  for(let z=-45;z<211;z+=6+random()*11){
    if(Math.abs(z-71)<17) continue;
    const x=215-.61*z+11+random()*4;
    for(let i=0;i<(compact?4:9);i++) {
      const u=(random()-.5)*9,v=random()*2.8;
      const px=x+u*c-v*s,pz=z+u*s+v*c,y=ground(px,pz);
      if(y<1.7)continue;
      const r=.48+random()*.94;
      mound(px,y,pz,r,r*(.72+random()*.58),greens[Math.floor(random()*greens.length)]);
      shade.push([px,pz,r*.95,r*.76]);
    }
  }
  // Little bands of shingle and rushes follow the surveyed waterline.
  for(let i=0;i<(compact?32:78);i++){
    const z=random()*260-46;
    if(Math.abs(z-71)<13)continue;
    const x=215-.61*z-10-random()*8;
    for(let j=0;j<6;j++){
      const u=4*random()-2,v=.7*random();
      const px=x+u*c-v*s,pz=z+u*s+v*c,y=ground(px,pz);
      if(y<.07||y>.53)continue;
      const r=.06+random()**3*.32;
      if(j<3) {
        mound(px,y,pz,r,.55*r,[0xa28d77,0x797971,0xb6a68d][j]);
        shade.push([px,pz,r,r*.5]);
      } else if(y>.18) {
        for(let k=0;k<7;k++){
          const a=k*.9,h=.2+random()*.4;
          const dx=.21*Math.cos(a),dz=.21*Math.sin(a);
          const p=point(px+dx*.37,y-.06,pz+dz*.37,0x716635,.7);
          point(px+dx*.37+.024,y-.05,pz+dz*.37+.064,0x909044,.82);
          point(px+dx*1.7,y+h,pz+dz*1.7,0xc1ca64,1.07);
          indices.push(p,p+1,p+2);
        }
      }
    }
  }
  // Stacked rescue boards beside the marshals. Each hull has an upswept
  // nose, contrasting rail and deck pad. Sample each support on the slope.
  for(const [z0,paint] of [[-6,0xff723d],[-34,0x05b9be],[127,0xff9d28],[140,0xe9563d],[174,0x009bad]]){
    const x0=215-.61*z0-10, y0=ground(x0,z0);
    if(y0<.17)continue;
    const pt=(u,h,v,col,k)=>point(x0+c*u-s*v,y0+h,z0+s*u+c*v,col,k);
    for(let j=0;j<2;j++){
      let last;
      for(const [u,w,lift] of [[-2.48,.04,.07],[-2.1,.33,.02],[-1.25,.42,0],[.75,.44,0],[1.65,.36,.046],[2.18,.22,.12],[2.52,.01,.24]]){
        const y=lift+.27+j*.25;
        const start=pt(u,y-.1,-w*.68,paint,.43);
        pt(u,y,-w,paint,.82);
        pt(u,y+.064,-w*.83,0xfff8dd,.97);
        pt(u,y+.074,0,Math.abs(u)<1.65?0x17648b:paint,1.12);
        pt(u,y+.064,w*.83,0xfff8dd,1);
        pt(u,y,w,paint,.94);
        pt(u,y-.1,w*.68,paint,.58);
        if(last!==undefined)join(last,start,7);
        last=start;
      }
    }
    for (const u of [-1.45,1.45]) {
      const y=ground(x0+c*u,z0+s*u)-y0;
      const first=pt(u-.08,y-.15,-.39,0x684941,.75);
      pt(u+.08,y-.15,-.39,0x684941,.7);
      pt(u+.08,y-.15,.39,0x684941,.75);
      pt(u-.08,y-.15,.39,0x684941,.9);
      for(const [du,v] of [[-.08,-.39],[.08,-.39],[.08,.39],[-.08,.39]])pt(u+du,.22,v,0xad875a,1);
      join(first,first+4,4);
    }
    for(let i=-2;i<=2;i++)shade.push([x0+c*i,z0+s*i,.44,.56]);
  }
  if(!indices.length)return;
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(xyz,3));
  geometry.setAttribute('color',new Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  const material=new MeshBasicMaterial({side:DoubleSide,vertexColors:true});
  material.userData.lakeHaze=true;
  const detail=new Mesh(geometry,material);
  detail.name='松原浜の低木と救助ボード';
  detail.userData.omitReflection=true;
  addShoreDetail(group,detail,1.41);
}
