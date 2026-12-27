import * as T from 'three';
import { paintedParts } from '../painted-parts.js';

const teal=0x008889,ink=0x143b52,ivory=0xfff8e4,gold=0xffac22,birch=0xeab974;

// A wing section on a padded cradle, not a second playable airplane. Form
// the ribs, partial film covering and trailing strip from the same section.
export function wingJig(rack,box) {
  const parts=paintedParts();
  const foot=t=>[t*8.76-4.38,1.73+.24*Math.max(t-.64,0),.04+.09*t*t];
  const chord=t=>1.04-.39*t*t;
  const section=new T.Shape();
  section.moveTo(-.45,0);
  section.bezierCurveTo(-.6,.13,-.21,.235,.54,.018);
  section.lineTo(.54,0);
  section.closePath();
  for(const [px,py,r] of [[-.355,.069,.043],[-.18,.081,.05],[.022,.063,.037],[.187,.044,.025]]){
    const hole=new T.Path();
    hole.absarc(px,py,r,0,2*Math.PI,true);
    section.holes.push(hole);
  }
  // Triangulate once. Neighbouring rib and skin stations share the profile.
  const rib=new T.ExtrudeGeometry(section,{depth:.032,bevelEnabled:false,curveSegments:3});
  rib.rotateY(-Math.PI/2);
  const shape=new T.Shape();
  shape.moveTo(-.467,-.006);
  shape.bezierCurveTo(-.61,.14,-.21,.243,.555,.024);
  shape.lineTo(.555,-.006);
  shape.closePath();
  const n=24;
  const sheet=new T.ExtrudeGeometry(shape,{depth:8.76/n+.002,bevelEnabled:false,curveSegments:7});
  sheet.rotateY(Math.PI/2);
  // Open bays expose the web and lightening holes. Both ends are already
  // heat-shrunk around the leading edge, with alignment tape at the seams.
  for(let i=0;i<=n;i++){
    const t=i/n,[x,y,z]=foot(t);
    if(i>=5&&i<=19)parts.paint(rib.clone().scale(1,chord(t),chord(t)),birch,x,y,z);
    if(i===n)break;
    const [nextX,nextY,nextZ]=foot((i+1)/n);
    const width=nextX-x;
    for(const [u,v,h,d,colour] of [[-.46,.037,.064,.046,ivory],[.525,.016,.032,.038,birch],[-.1,.083,.092,.09,ink]]){
      const a=z+u*chord(t),b=nextZ+u*chord((i+1)/n);
      parts.paint(new T.BoxGeometry(width+.005,h,d).rotateY(-Math.atan2(b-a,width)).rotateZ(Math.atan2(nextY-y,width)),
        colour,x+width*.5,(y+nextY)*.5+v*chord(t),(a+b)*.5);
    }
    if(i>=5&&i<19)continue;
    const skin=sheet.clone();
    const p=skin.attributes.position;
    for(let j=0;j<p.count;j++){
      const u=t+p.getX(j)/8.76;
      const [dx,dy,dz]=foot(u);
      p.setXYZ(j,dx,dy+p.getY(j)*chord(u),dz-p.getZ(j)*chord(u));
    }
    skin.computeVertexNormals();
    parts.paint(skin,i===2||i===21?gold:i<2||i>21?teal:ivory);
  }
  rib.dispose();
  sheet.dispose();
  // Shoes cross the two upper rails and carry the spar.
  for(const t of [.1,.36,.61,.88]){
    const [x,y]=foot(t);
    box(rack,ink,x,1.61,0,.18,.098,1.23);
    box(rack,teal,x,(y+1.655)/2,0,.16,y-1.655,.76);
  }
  const mesh=new T.Mesh(parts.finish(),new T.MeshStandardMaterial({vertexColors:true,roughness:.57}));
  mesh.name='フィルム張り作業中の主翼';
  mesh.receiveShadow=true;
  rack.add(mesh);
}

// Drafting table on the side wall. Keep line widths thick enough to read
// across the bay. The plan and the end view describe the same tapered wing.
function drawing(c) {
  c.fillStyle='#0b5274';
  c.fillRect(0,0,1024,384);
  function path(colour,width,points) {
    c.strokeStyle=colour;c.lineWidth=width;c.beginPath();
    for(const [x,y] of points)c.lineTo(x,y);
    c.stroke();
  }
  for(let i=0;i<1024;i+=32) {
    path('#23617d',1,[[i,0],[i,384]]);
    if(i<384)path('#23617d',1,[[0,i],[1024,i]]);
  }
  const line='#b8edee',brass='#ffc65b';
  for(const s of [-1,1]) {
    const plan=t=>[512+s*t*442,86+t*t*17];
    const edge=t=>[512+s*t*442,143-t*t*16];
    for(let i=0;i<=40;i++)path(line,i%8?1.5:4,[plan(i/40),edge(i/40)]);
    const stations=Array.from({length:21},(_,i)=>i*.05);
    path(line,4,stations.map(plan));
    path(line,4,stations.map(edge));
    path(brass,3,[[512,106],[512+s*442,111]]);
    path(line,4,[[512,27],[512+s*14,92],[512+s*9,172],[512,236]]);
    path(line,4,[[512,222],[512+76*s,227],[512+76*s,244],[512,244]]);
    path(line,5,[[512,318],[512+s*279,312],[512+s*442,278]]);
    path(brass,3,[[73,55],[952,55]]);
  }
  for(const x of [73,512,952])path(brass,3,[[x,40],[x,72]]);
  path(line,4,[[497,320],[503,346],[521,346],[527,320]]);
  c.strokeStyle='#e6f4ea';c.lineWidth=5;c.strokeRect(12,12,1000,360);
  c.fillStyle=brass;c.fillRect(802,314,185,36);
  c.fillStyle='#123853';c.font='bold 24px sans-serif';c.fillText('主翼  ／  1:25',817,340);
}

export function draftingBay(g,box,panel,canvasMap,z){
  const map=canvasMap(1024,384,drawing);
  const x=-6,d=z-.48;
  box(g,birch,x,2.01,d,7.3,2.82,.12);
  panel(g,7.15,2.68,x,2.01,d-.073,new T.MeshBasicMaterial({map}));
  box(g,teal,x,3.49,d-.1,7.46,.17,.43);
  box(g,ivory,x,3.4,d-.29,7.32,.053,.06);
  box(g,birch,x,.93,z-1.03,7.3,.085,1);
  for(const k of [-1,0,1]){
    const cx=x+k*2.7;
    box(g,ink,cx,.44,z-1.02,1.65,.89,.84);
    box(g,teal,cx,.49,z-1.45,1.58,.76,.036);
    for(let j=0;j<3;j++)box(g,0xa2bdc4,cx,.31+j*.24,z-1.49,1.42,.034,.06);
  }
  for(let j=0;j<4;j++){
    box(g,j===1?gold:ivory,x-2+j*.24,1.18,z-1,.18,.43,.26);
    box(g,ink,x-2+j*.24,1.33,z-1.14,.11,.054,.025);
  }
}

// Models hang above a timber slat wall. The broad wings sit parallel to
// the visitor's line of travel with the fuselages pointing down.
export function flightGallery(g,box,z) {
  const wall=z-.46;
  box(g,ink,0,2.16,wall,17.6,4.31,.12);
  for(let i=-36;i<=36;i++)box(g,i%3?0x975929:0xaa7139,i*.24,2.14,wall-.11,.186,4.24,.1);
  for(const y of [.12,4.22])box(g,teal,0,y,wall-.21,17.6,.22,.35);
  for(const [i,tint] of [0x07677b,0xdb6b32,0x13a99d].entries()){
    const x=(i-1)*5.74,parts=paintedParts();
    const boom=1.22+i*.11;
    parts.oval(ivory,0,-.23,0,.17,.55,.18,12);
    parts.oval(tint,0,-.25,-.08,.132,.353,.14,10);
    parts.box(ink,0,boom/2,0,.054,boom,.054);
    parts.box(ivory,0,boom,0,.984,.19,.066);
    parts.box(tint,0,boom-.08,-.14,.045,.34,.34);
    parts.box(ivory,0,0,-.18,2.94,.385,.083);
    for(const side of [-1,1]){
      const sweep=.09+i*.078;
      for(const [u,length,colour] of [[.155,.31,ivory],[.42,.22,tint],[.59,.12,gold],[.84,.38,tint]]){
        const tip=new T.BoxGeometry(length,.354-u*.17,.078).rotateZ(side*sweep);
        parts.paint(tip,colour,(1.47+u*Math.cos(sweep))*side,u*Math.sin(sweep),-.18);
      }
    }
    const model=new T.Mesh(parts.finish(),new T.MeshStandardMaterial({vertexColors:true,roughness:.56}));
    model.position.set(x,1.84,wall-.36);
    model.rotation.z=-.11;
    model.name='展示模型 '+(i+1);
    g.add(model);
  }
}
