import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial,
} from 'three';
import { paintedParts } from '../painted-parts.js';

// AirCraft's 2016 test photos show two unequal fin panels, pale D-boxes
// and translucent blue film. Keep the simulator's hinge stations and areas.
// Spans and colours below are estimates, not measurements of that aircraft.
const axis = 1.375;
const foam = 0xfff2bc, glass = 0x91d9e9, rib = 0x48677a, spar = 0x223c51;
const section = (vertical,s,h,z) => vertical ? [-h,s,z] : [s,h,z];

function tail(vertical) {
  const frame=paintedParts(), film=paintedParts();
  const centre=vertical ? axis : 0;
  const chord=s=>vertical
    ? .874-.212*Math.abs((s-axis)/(s>axis ? 2.2 : .7))
    : .725-.215*Math.abs(s)/1.69;
  const point=(s,u,side=1)=>{
    const c=chord(s);
    const h=.117*c*Math.sqrt(u)*(1-u);
    return section(vertical,s,side*h,c*(u-.25));
  };
  const panel=(start,end,count)=>{
    const rows=Array.from({length:count+1},(_,i)=>start+i*(end-start)/count);
    // The leading D-box and taut film meet at the spar. Draw both skins
    // without caps, closing the tips with the same section as the ribs.
    function veneer(assembly,us,side,tint) {
      const points=[], triangles=[];
      for(const s of rows) for(const [j,u] of us.entries()) {
        const i=points.length/3;
        points.push(...point(s,u,side));
        if(s===start || !j)continue;
        const k=i-us.length;
        if(side>0)triangles.push(k-1,k,i-1, k,i,i-1);
        else triangles.push(k-1,i-1,k, k,i-1,i);
      }
      const geo=new BufferGeometry();
      geo.setAttribute('position',new Float32BufferAttribute(points,3));
      geo.setIndex(triangles);
      geo.computeVertexNormals();
      assembly.paint(geo,tint);
    }
    for(const sign of [-1,1]) {
      veneer(frame,[0,.008,.03,.067,.125,.19,.29],sign,
        (x,y)=>vertical && y>axis && y<axis+.86 ? glass : foam);
      veneer(film,[.29,.49,.73,.96],sign,glass);
      veneer(frame,[.96,1],sign,0x78b7ca);
    }
    // Fit the webs inside the same section as the film. Their narrow top
    // and bottom flanges remain visible looking straight through a panel.
    for(const [i,s] of rows.entries()) {
      const rim=i===0 || i===count;
      const web=[], faces=[];
      for(const u of [.008,.067,.19,.29,.49,.73,.96,.999]) {
        const k=web.length/3;
        for (const [sign,skin] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
          const span=Math.min(end,Math.max(start,s+sign*.006));
          web.push(...point(span,u,skin*.985));
        }
        if(!k)continue;
        for(let j=0;j<4;j++){
          const a=k+j, b=k+(j+1)%4;
          faces.push(a-4,b-4,a, b-4,b,a);
        }
      }
      const geo=new BufferGeometry();
      geo.setAttribute('position',new Float32BufferAttribute(web,3));
      geo.setIndex(faces);
      geo.computeVertexNormals();
      frame.paint(geo,rim?0x91c6cf:rib);
    }
  };
  if(vertical) {
    panel(axis-.70,axis-.075,3);
    panel(axis+.075,axis+2.20,10);
  } else {
    panel(-1.69,-.064,8);
    panel(.064,1.69,8);
  }
  const [x,y,z]=section(vertical,centre+(vertical?.75:0),0,0);
  frame.box(spar,x,y,z,vertical?.027:3.38,vertical?2.90:.027,.027);
  const pieces=[frame,film].map((assembly,i)=>{
    const material=new MeshStandardMaterial({vertexColors:true,side:DoubleSide,roughness:i?.3:.6,
      transparent:!!i,opacity:i?.23:1,depthWrite:!i});
    material.name=i?'film':'plank';
    material.forceSinglePass=true;
    const mesh=new Mesh(assembly.finish(),material);
    mesh.name='tail-skin';
    mesh.receiveShadow=true;
    mesh.castShadow=!i;
    return mesh;
  });
  return pieces;
}

function tailboom(model) {
  const fittings=model.getObjectByName('drive-shaft-metal');
  const collar=fittings.geometry.clone();
  const p=collar.attributes.position;
  // The original elevator sat on a pedestal. Shorten its riser to the
  // surrounding collar now that the horizontal spar passes through it.
  for(let i=0;i<p.count;i++) {
    if(p.getZ(i)>5 && p.getY(i)>axis+.059)p.setY(i,axis+.059);
  }
  const parts=paintedParts();
  parts.paint(collar,0xc6cfcd);
  // Tape at the boom joints and the white spinner's seam. Batch it with
  // the existing fittings rather than adding one draw per tape ring.
  for(const z of [-2.189,1.05,1.10,1.57,2.18,2.56,2.71,3.13,3.44,3.85,4.33,5.11,5.20]) {
    const radius=z<0?.059:.056;
    const band=new CylinderGeometry(radius,radius,z<0?.025:.018,12,1,true);
    parts.paint(band.rotateX(Math.PI/2),0xc43a31,0,axis,z);
  }
  fittings.geometry=parts.finish();
  fittings.material=new MeshStandardMaterial({vertexColors:true,roughness:.48});
}

function paintRotor(model) {
  const rotor=model.getObjectByName('propeller');
  const spinner=model.getObjectByName('drive-shaft-foam');
  spinner.material=spinner.material.clone();
  spinner.material.color.setHex(0xfffef7);
  // Keep the original sections and radius for the dynamic exposure and
  // water contact solver. Never paint the shared Ren template in place.
  const blue=new Color(0x067aca), cream=new Color(0xfff1c5);
  const colourAt=y=>Math.abs(y)>1.31 ? cream : blue;
  const radii=[];
  const paint=rotor.children[0].material.clone();
  paint.color.setHex(0xffffff);
  paint.vertexColors=true;
  paint.roughness=.29;
  for (const blade of rotor.children) {
    const shape=blade.geometry.clone(), p=shape.attributes.position;
    const colors=new Float32BufferAttribute(new Float32Array(p.count*3),3);
    const rows=new Set();
    for(let i=0;i<p.count;i++) {
      const y=Math.abs(p.getY(i)), c=colourAt(y);
      colors.setXYZ(i,c.r,c.g,c.b);
      rows.add(y);
    }
    shape.setAttribute('color',colors);
    blade.geometry=shape;
    blade.material=paint;
    radii.push(...[...rows].sort((a,b)=>a-b));
  }
  // Exposure updates alpha only. Give every swept row the same RGB as its
  // blade section so spinning up cannot suddenly turn the propeller black.
  const sweep=model.getObjectByName('propeller-exposure');
  sweep.material.color.setHex(0xffffff);
  const rgb=sweep.geometry.attributes.color, columns=rgb.count/radii.length;
  for(let i=0;i<rgb.count;i++) {
    const c=colourAt(radii[Math.floor(i/columns)]);
    rgb.setXYZ(i,c.r,c.g,c.b);
  }
}

export function fitTail(model) {
  const elevator=model.getObjectByName('elevator-hinge');
  const rudder=model.getObjectByName('rudder-hinge');
  elevator.position.y=axis;
  elevator.clear().add(...tail(false));
  rudder.clear().add(...tail(true));
  tailboom(model);
  paintRotor(model);
}
