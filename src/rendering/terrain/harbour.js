import { vehicles } from './vehicles.js';
import { groundHeight } from './ground-height.js';
import { addFarmland } from './farmland.js';
import { addBeachTeams } from './beach-teams.js';
import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry } from 'three';

// The quay and paths are traced in local metres on the Matsubara ortho.
// The temporary regatta camp and vehicles are a plausible summer layout.
export function addHarbour(group, foliage, phone) {
  const height = groundHeight(group);
  const fleet = vehicles(group,phone);
  let seed = 417;
  const random = () => (seed = Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  const parts = [], crowns = [], shade = [];
  const chalk=0xf7f2df, steel=0x667581, zinc=0xb8c0bd, tar=0x28323a;
  const paint=[chalk,0xc7cece,0x285880,0x923d32,0x475463,0xeee9de];
  function frame(x,z,angle) {
    const basis = new Matrix4().makeRotationY(-angle).setPosition(x,0,z);
    return (u,y,v,w,h,d,color,tilt=0) => {
      const matrix = new Matrix4().makeRotationX(tilt).scale({x:w,y:h,z:d});
      matrix.setPosition(u,y,v).premultiply(basis);
      parts.push([matrix,color]);
    };
  }
  function line(x,z,endX,endZ,interval,place) {
    const dx=endX-x, dz=endZ-z, angle=Math.atan2(dz,dx);
    const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/interval));
    for (let i=0; i<=n; i++) place(x+i*dx/n,z+i*dz/n,angle,i);
  }

  // The retaining wall returns north at the western breakwater.
  function wall(x,z,xx,zz,landing) {
    const length=Math.hypot(xx-x,zz-z), angle=Math.atan2(zz-z,xx-x);
    const put=frame(x,z,angle);
    const n=Math.ceil(length/5), w=length/n;
    for(let i=0;i<n;i++) {
      const u=w*(i+.5);
      put(u,.57,0,w-.028,1.6,1.35,random()>.42?0x918d81:0x837e73);
      put(u,1.39,0,w-.036,.2,1.55,0xc4bca8);
      put(u,.22,.68,w,.55,.12,0x515942);
      if(landing) {
        put(u,1,.79,.29,.99,.32,tar);
        if(i%2) put(u,1.61,.04,.31,.32,.34,tar);
      } else {
        put(u,1.88,0,.11,.93,.11,steel);
        put(u,2.29,0,w,.1,.11,zinc);
      }
    }
  }
  wall(92,-202,271,-128,true);
  wall(92,-202,78,-330,false);
  wall(78,-330,37,-496,false);
  const waterfront=Math.atan2(74,179);
  const pier=frame(92,-202,waterfront);
  for(const u of [24,49,99,127]) {
    pier(u,.68,6.4,1.85,.35,12.8,0xab906e);
    for(const v of [2,6,10,12.6]) for(const s of [-1,1]) {
      pier(u+s,.55,v,.21,1.58,.21,0x453e32);
      pier(u+s,1.31,v,.24,.15,.24,chalk);
    }
  }
  // Blue and white rescue launches alongside the finger piers.
  for(const u of [21.4,51.6,96.4,101.6,129.6]) {
    fleet.boat(92+u*Math.cos(waterfront)-7*Math.sin(waterfront),
      -202+u*Math.sin(waterfront)+7*Math.cos(waterfront),waterfront);
    for(const sign of [-1,1]) {
      pier(u+.72*sign,1.52,7.27,.064,.81,.064,chalk);
      pier(u+sign,1.19,8.3,.063,.055,2.8,zinc);
    }
    pier(u,1.87,6.4,1.94,.16,2.16,u>100?0xf18a33:chalk);
    pier(u+.53,2.75,6,.06,1.88,.06,steel);
    pier(u,.65,10.2,.59,1.08,.76,tar);
  }
  function van(x,z,a,i) {
    if(random()<.21) return;
    const angle=a+(random()-.5)*.14+(i%4===2?Math.PI:0);
    const put=frame(x,z,angle);
    const y=height(x,z), color=paint[Math.floor(random()*paint.length)], tall=i%3===0;
    fleet.car(x,y,z,angle,color,tall);
    put(0,y+.07,0,1.88,.11,4.14,0x383739);
    put(0,y+.54,2.224,1.08,.23,.06,tar);
    put(0,y+.39,2.27,.46,.15,.05,chalk);
    for(const side of [-1,1]) {
      put(.668*side,y+.65,2.195,.37,.15,.085,0xf5f9ee);
      put(.669*side,y+.62,-2.206,.37,.18,.08,0xaf2b21);
      put(.96*side,y+1.03,1,.24,.13,.2,color);
      put(.823*side,y+(tall?1.36:1.16),-.21,.135,tall?.94:.57,.113,tar);
    }
    shade.push([x,z,2.7,1.5]);
  }
  line(238,-293,242,-244,3.3,van);
  line(184,-277,186,-236,3.2,van);
  line(126,-201,166,-185,3.4,van);
  line(178,-212,228,-191,3.5,van);
  line(132,-401,188,-426,3.6,van);
  fleet.finish();
  function pavilion(x,z,a,i) {
    const put=frame(x,z,a);
    const trim=[0x21608a,0x328783,0xde7032,0x21608a][i%4];
    put(0,3,-2.85,7.6,2.6,.12,0xa4a593);
    put(0,2.2,-.6,6.8,1,.97,0x606868);
    for(const sign of [-1,1]) {
      put(0,4.97,sign*1.56,8.18,.18,3.46,chalk,sign*.39);
      put(0,4.26,sign*3.12,8.19,.36,.15,trim);
      for(const v of [-2.9,2.9]) put(sign*3.82,3,v,.11,3.35,.11,zinc);
    }
    if(i%2===0) {
      put(4.7,5,2,.09,6.9,.09,steel);
      put(5.29,6.27,2,1.18,4.1,.09,trim);
      for(const y of [5.9,6.6,7.3]) put(5.3,y,2,.55,.38,.12,chalk);
    }
    shade.push([x,z,5,3.7]);
  }
  line(126,-264,175,-257,10,pavilion);
  line(143,-294,183,-288,10,pavilion);
  line(209,-243,215,-217,11,pavilion);
  function light(x,z,a,i) {
    const put=frame(x,z,a);
    put(0,5.5,0,.19,8.6,.19,steel);
    put(0,9.73,1,.15,.15,2,zinc);
    put(0,9.62,1.94,.56,.29,1.13,steel);
    put(0,9.47,1.94,.46,.1,1,chalk);
    if(i%3===0) put(0,4,.18,.73,1.1,.13,0x266797);
  }
  line(100,-228,239,-186,30,light);
  line(289,-196,278,-385,37,light);
  line(221,-200,213,-310,29,light);
  // Hedges, windbreaks and deciduous trees in the open spaces between pines.
  function grove(x,z,angle,i,size) {
    const h=size ?? (z>-240 && z<-180 ? 1.1+random()*1.7 : 1.7+random()*3.5);
    const base=height(x,z);
    if(base>=8) return; // The road survey continues into the wooded hills.
    const width=.85+random()*.56;
    const put=frame(x,z,angle);
    put(0,base+h*.32,0,.23,h*.75,.23,0x58473a);
    const distant=x*x+z*z>460*460;
    const spread=distant?0:h*.45; // A single crown stays centred on its trunk.
    for(let j=0;j<(distant?1:phone?2:4);j++) {
      const size=j<2?h*(.72+random()*.28):1.2+random()*1.95;
      const y=base+(j<2?h*.79:size*.29);
      const m=new Matrix4().makeRotationY(Math.atan2(-x,-z)+(j%2?1:-1)*.46).scale({x:size*width,y:size*(1.1+random()*.37),z:1});
      m.setPosition(x+(random()-.5)*spread,y,z+(random()-.5)*spread);
      crowns.push([m,new Color().setRGB(.51+random()*.42,.52+random()*.42,.54+random()*.54)]);
    }
    shade.push([x,z,h*.64,h*.49]);
  }
  for(const [x,z,endX,endZ,spacing] of [
    [102,-231,135,-220,3],[145,-217,193,-206,3],[204,-203,238,-192,3],
    [93,-307,205,-312,4],[211,-317,191,-407,4],[212,-309,224,-237,5],
    [284,-238,274,-343,6],[231,-234,278,-231,5],[108,-378,175,-396,5],
    [82,-356,159,-376,6],[52,-442,71,-383,5],[64,-450,192,-506,6],
    [304,-324,276,-436,7],[317,-245,333,-357,8],[236,-158,260,-148,4],
    [236,-24,200,63,6],[179,110,152,180,8],[114,252,57,339,7],
  ]) line(x,z,endX,endZ,spacing,grove);

  addFarmland(group,height,frame,grove,phone);
  addBeachTeams(group,frame,shade,phone);
  const body=new BoxGeometry(1,1,1);
  const normals=body.attributes.normal, colors=normals.clone();
  for(let i=0;i<colors.count;i++) {
    const v=.71+.44*normals.getY(i)-.2*normals.getX(i)-.11*normals.getZ(i);
    colors.setXYZ(i,v,v,v);
  }
  body.setAttribute('color',colors);
  const material=new MeshBasicMaterial({vertexColors:true});
  material.userData.lakeHaze=true;
  function batch(geometry,surface,rows,name) {
    const mesh=new InstancedMesh(geometry,surface,rows.length);
    mesh.name=name;
    const tint=new Color();
    rows.forEach(([m,c],i)=>{ mesh.setMatrixAt(i,m);mesh.setColorAt(i,tint.set(c)); });
    group.add(mesh);
  }
  batch(body,material,parts,'Matsubara regatta quay');
  batch(new PlaneGeometry(1,1),foliage,crowns,'Matsubara harbour trees');
  return shade;
}
