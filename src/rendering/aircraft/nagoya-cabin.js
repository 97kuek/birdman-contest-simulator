import {
  BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial,
} from 'three';
import { paintedParts } from '../painted-parts.js';
import { finishGlazing, finishShell, spinnerCuff } from './cabin-finish.js';
import { renSparHeight, renBend, halfSpan } from '../../domain/ren-wing.js';

// The competition cowl seen on AirCraft's July 16, 2016 test flight.
// The rounded lower pod closes against a creased boat-tail. The sill and
// roof of the transparent door meet at different stations on each end.
// [aft, half beam, keel, chine, crown, aft at crown, squareness]
const sections = [
  [-1.740,0,.067,.067,.067,-1.740,0],
  [-1.727,.061,-.003,.068,.139,-1.727,0],
  [-1.688,.113,-.060,.073,.202,-1.688,0],
  [-1.628,.164,-.111,.081,.259,-1.628,0],
  [-1.533,.212,-.168,.092,.317,-1.533,0],
  [-1.395,.251,-.215,.105,.378,-1.414,0],
  [-1.232,.284,-.259,.117,.438,-1.288,0],
  [-1.040,.310,-.295,.127,.495,-1.176,0],
  [-.842,.329,-.322,.134,.540,-1.073,0],
  [-.684,.342,-.339,.136,.595,-.917,.1],
  [-.435,.357,-.353,.138,.705,-.602,.22],
  [-.176,.363,-.359,.140,.850,-.277,.48],
  [ .062,.363,-.356,.142,.982, .044,.73],
  [ .200,.355,-.345,.236,1.036, .271,.87],
  [ .356,.338,-.323,.385,1.055, .456,.96],
  [ .536,.314,-.285,.558,1.060, .644,1],
  [ .651,.293,-.233,.657,1.051, .758,1],
  [ .756,.267,-.169,.667,1.028, .868,1],
  [ .930,.221, .033,.685,.962,1.068,1],
  [1.134,.151, .271,.702,.881,1.276,1],
  [1.325,.078, .506,.718,.807,1.458,1],
  [1.555,0,.735,.735,.735,1.555,1],
];
const front=8, back=16;
const steps=12;
// The tail has a planar upper facet. Keep the front of the door curved to
// clear the rider's knees. All edge strips use the actual skin vertices.
function profile([z,w,keel,sill,crown,roofZ,flat], upper) {
  return Array.from({length:2*steps+1},(_,i)=>{
    const u=(i-steps)/steps, a=Math.abs(u)*Math.PI/2;
    const rise=Math.abs(u)===1?0:Math.cos(a);
    if(!upper) return [w*Math.sin(u*Math.PI/2),sill+(keel-sill)*rise**.87,z];
    const h=rise*(1-flat)+flat*(1-Math.abs(u)**2.8);
    const x=Math.abs(u)===1?1:Math.sin(a)*(1-flat)+flat*(Math.abs(u)+.1*Math.sin(2*a));
    return [w*Math.sign(u)*x,sill+(crown-sill)*h,z+(roofZ-z)*h];
  });
}
const underside=sections.map(s=>profile(s,false));
const canopy=sections.map(s=>profile(s,true));

function skin(clear) {
  const vertices=[], indices=[];
  function strip(rows,first,last,reverse) {
    const stride=2*steps+1;
    for(let i=first;i<=last;i++) for(const [j,p] of rows[i].entries()) {
      const n=vertices.length/3;
      vertices.push(...p);
      if(i===first || !j)continue;
      const a=n-stride-1,b=n-stride,c=n-1;
      // At both tips a whole section collapses to one point. Emit fans
      // there, without the second (zero area) triangle of each quad.
      if(sections[i-1][1]) indices.push(a,reverse?c:b,reverse?b:c);
      if(sections[i][1]) indices.push(b,reverse?c:n,reverse?n:c);
    }
  }
  if(clear)strip(canopy,front,back,true);
  else {
    strip(underside,0,sections.length-1,false);
    strip(canopy,0,front,true);
    strip(canopy,back,sections.length-1,true);
  }
  const g=new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute(vertices,3));
  g.setIndex(indices);
  if(clear)g.computeVertexNormals();
  else finishShell(g);
  return g;
}

function doorEdges(rim,braces) {
  const ivory=0xf6f7f4, seam=0x748c99;
  for(const i of [front,back]) {
    rim.line(seam,.009,canopy[i],24);
    rim.line(ivory,.008,canopy[i].map(([x,y,z])=>[x,y,z+(i===front?-.008:.008)]),24,false,5);
  }
  for(const side of [-1,1]) {
    const at=(i,j)=>canopy[i][steps+side*j];
    const edge=canopy.map((_,i)=>at(i,steps));
    // A recessed joint on the nose, a rolled lip on the door, and the
    // shoulder crease which continues up to the aft cutoff.
    rim.line(0xbccec9,.0027,edge.slice(0,front+1),18,false,5);
    rim.line(seam,.009,edge.slice(front,back+1),26);
    rim.line(ivory,.007,edge.slice(front,back+1).map(([x,y,z])=>[x,y+.009,z]),26);
    rim.line(0xd8e2dc,.004,edge.slice(back),12,false,5);
    // Clear film follows two narrow splines. Keep the cockpit view clear.
    braces.line(0xa2c3cb,.004,Array.from({length:back-front+1},(_,j)=>at(front+j,9)),24);
    braces.line(0xe2eeec,.005,[at(front,12),at(9,10),at(10,8),at(11,6),at(12,4),at(13,2),at(14,0)],20);
    braces.line(0xa0b9bf,.005,[at(11,12),at(12,11),at(13,10),at(14,9),at(15,8),at(back,7)],16);
    const x=side*.364;
    rim.box(0x455c68,x,.14,-.303,.012,.022,.086);
    rim.line(0xe6e8dd,.006,[[x,.14,-.333],[x+side*.012,.14,-.33],[x+side*.012,.14,-.282],[x,.14,-.272]],8);
  }
}

function mounts(parts) {
  // The photograph shows slim exposed posts, with red tape at the top
  // and a white raised collar where the rear post enters the shell.
  for(const [z,slope,base] of [[-1.04,0,.55],[.72,.43/1.6,1.06]]) {
    const band=(y,r1,r2,h,c)=>{
      const g=new CylinderGeometry(r1,r2,h,16,1,true).rotateX(Math.atan(slope));
      parts.paint(g,c,0,y,z+(y-1.375)*slope);
    };
    band(1.300,.033,.033,.032,0xbb362c);
    band(1.275,.032,.032,.006,0xe69468);
    // Blend the collar onto the sloping door and ease it into the post.
    const foot=slope ? .088 : .066;
    const points=[], faces=[], steps=16;
    for(const [radius,rise,tilt] of [[foot,-.012,1],[foot,.003,1],[.05,.012,.65],[.039,.026,.2],[.036,.043,0]]) {
      for(let i=0;i<steps;i++) {
        const a=2*Math.PI*i/steps;
        const x=radius*Math.sin(a), dz=radius*Math.cos(a);
        const crown=slope
          ? .026*Math.min(0,dz)-.08*Math.max(0,dz-.01)-x*x
          : .35*dz-2*x*x;
        const y=base+rise+tilt*crown;
        const k=points.length/3;
        points.push(x,y,z+dz+(y-1.375)*slope);
        const next=i===steps-1?k-steps+1:k+1;
        if(k>=steps)faces.push(k-steps,next-steps,k,k,next-steps,next);
      }
    }
    const collar=new BufferGeometry();
    collar.setAttribute('position',new Float32BufferAttribute(points,3));
    collar.setIndex(faces);
    collar.computeVertexNormals();
    parts.paint(collar,0xecf1ef);
    band(base+.044,.036,.037,.01,0x748997);
    band(base+.051,.028,.036,.005,0x455c68);
  }
  // Small lugs at the rear axle, under the cut-away tail.
  for(const s of [-1,1]){
    parts.line(0x374752,.009,[[s*.02,-.33,.29],[s*.046,-.257,.49]],3);
    parts.line(0x84949c,.006,[[s*.021,-.33,-1.04],[s*.04,-.27,-.976]],3);
  }
}

function trim(parent,parts,name) {
  const item=new Mesh(parts.finish(),new MeshStandardMaterial({vertexColors:true,roughness:.48}));
  item.name=name;
  item.userData.excludeFromHull=true;
  parent.add(item);
  return item;
}

// The two red pressure probes attach to the leading edge, not the pod.
// The roots follow the local deflection of the wing on launch and in flight.
function probes(model) {
  const station=2.8, x=station*model.userData.wingSpan/(2*halfSpan);
  const y=renSparHeight(station)-.020, bend=renBend(station);
  const parts=paintedParts();
  for(const side of [-1,1]){
    const tube=(from,to,r1,r2,tint)=>{
      const g=new CylinderGeometry(r1,r2,to-from,10).rotateX(-Math.PI/2);
      parts.paint(g,tint,side*x,y,-(to+from)/2);
    };
    tube(.334,.461,.022,.042,0xf7f8ec);
    tube(.405,.418,.032,.034,0xbf3d2b);
    tube(.459,.964,.007,.020,0xc23428);
    tube(.964,1.025,.003,.004,0xaabdc5);
  }
  const pair=trim(model,parts,'名大・ピトー管');
  return wing=>{
    const left=wing?.leftTip??0, right=wing?.rightTip??0;
    pair.position.y=bend*(left+right)/2;
    pair.rotation.z=bend*(right-left)/(2*x);
  };
}

export function fitCabin(model) {
  // Slanted glazing must not add a separate water section per vertex.
  // Intersect its ridge with each transverse frame at the keel station.
  model.userData.waterStations=sections.map(([aft,width,low])=>{
    const i=Math.max(1,sections.findIndex(row=>row[5]>=aft));
    const a=sections[i-1], b=sections[i];
    const high=a[4]+(b[4]-a[4])*(aft-a[5])/(b[5]-a[5]);
    return {aft,width,low,high};
  });
  const shell=model.getObjectByName('foam-fairing').material.clone();
  shell.color.setHex(0xf9fbf8);
  shell.roughness=.57;
  shell.vertexColors=true;
  shell.side=DoubleSide;
  const glass=model.getObjectByName('windshield').material.clone();
  glass.color.setHex(0xc4ecf9);
  glass.opacity=.24;
  glass.roughness=.22;
  for(const part of [...model.children]) {
    if(['foam-fairing','windshield','ren-cockpit-frame-trim','ren-cockpit-frame-laminates',
      'ren-cockpit-frame-','ren-cockpit-frame-foam'].includes(part.name))part.removeFromParent();
  }
  for(const clear of [false,true]) {
    const piece=new Mesh(skin(clear),clear?glass:shell);
    if(clear)finishGlazing(piece);
    piece.name=clear?'windshield':'foam-fairing';
    piece.castShadow=!clear;
    piece.receiveShadow=true;
    piece.renderOrder=clear?2:0;
    model.add(piece);
  }
  const rail=paintedParts(), braces=paintedParts();
  doorEdges(rail,braces);
  mounts(rail);
  spinnerCuff(rail.paint,0xc43a31);
  trim(model,rail,'名大・窓の縁');
  const hoops=trim(model,braces,'名大・透明扉の骨組み');
  model.userData.showCanopyFrame=visible=>{hoops.visible=visible;};
  return probes(model);
}
