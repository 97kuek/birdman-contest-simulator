import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paintedParts } from '../painted-parts.js';

const navy=0x123853, enamel=0x007793, steel=0xc2d8e3, dark=0x173344, yellow=0xffbf22;

function cartGeometry(){
  const {paint,box,line,finish}=paintedParts();
  box(navy,0,.387,0,.718,.54,.39,.022);
  for(const s of [-1,1]){
    box(enamel,s*.349,.394,0,.034,.541,.4,.012);
    for(const d of [-1,1]){
      const x=s*.29,z=d*.137;
      box(steel,x,.099,z,.061,.065,.042);
      paint(new T.TorusGeometry(.034,.015,6,12),dark,x,.049,z);
      paint(new T.CylinderGeometry(.024,.024,.033,10).rotateX(Math.PI/2),steel,x,.049,z);
    }
  }
  // Top drawer left ajar, with the second driver still in the tray.
  box(dark,0,.555,.26,.63,.04,.18);
  for(const x of [-.31,.31])box(steel,x,.582,.26,.014,.09,.18);
  box(yellow,-.16,.597,.29,.149,.039,.042,.01);
  box(steel,.009,.597,.29,.19,.011,.011);
  for(let i=0;i<4;i++){
    const y=.582-i*.124;
    const z=i===0?.35:.2;
    box(enamel,0,y,z,.66,.115,.019,.008);
    box(dark,0,y+.023,z+.012,.617,.032,.016);
    box(steel,0,y+.033,z+.021,.628,.015,.022);
    box(0xfdf4dc,-.205,y-.023,z+.012,.143,.033,.003);
    box(i%2?0xff7055:yellow,-.26,y-.023,z+.014,.026,.033,.003);
    box(navy,-.194,y-.023,z+.014,.074,.006,.003);
  }
  line(steel,.015,[[.348,.592,-.135],[.442,.592,-.135],[.442,.592,.135],[.348,.592,.135]],14);
  box(dark,0,.687,0,.77,.058,.442,.018);
  box(0x476678,0,.716,0,.727,.012,.396);
  for(const side of [-1,1]){
    box(steel,0,.726,.205*side,.72,.012,.015);
    box(steel,side*.369,.726,0,.012,.012,.41);
  }
  const driver=paintedParts();
  driver.paint(new T.CylinderGeometry(.022,.028,.144,10).rotateX(Math.PI/2),0xff6844,0,0,.09);
  driver.paint(new T.CylinderGeometry(.026,.026,.035,10).rotateX(Math.PI/2),dark,0,0,.031);
  driver.paint(new T.CylinderGeometry(.006,.006,.155,8).rotateX(Math.PI/2),steel,0,0,-.063);
  for(const z of [.069,.098,.127])driver.paint(new T.TorusGeometry(.026,.0025,4,10),dark,0,0,z);
  // Rotate the finished driver as a unit without repainting its ferrule.
  const handle=driver.finish().rotateY(-.61).translate(-.208,.748,0);
  // Roll of masking tape, caliper with sliding jaw, and socket rail.
  paint(new T.TorusGeometry(.061,.02,8,18).rotateX(Math.PI/2),0xffde85,.042,.745,-.073);
  box(steel,-.036,.731,.079,.21,.012,.019);
  for(const x of [-.125,-.045])box(steel,x,.736,.112,.013,.019,.077);
  box(dark,-.048,.744,.081,.047,.015,.041);
  for(const [x,z] of [[.31,.12],[.28,.066],[.13,.127],[.22,-.11],[.253,-.043]]) {
    paint(new T.CylinderGeometry(.022,.022,.044,8),steel,x,.744,z);
    paint(new T.CylinderGeometry(.014,.014,.003,6),dark,x,.766,z);
  }
  const body=finish();
  const cart=mergeGeometries([body,handle]);
  body.dispose();handle.dispose();
  return cart;
}

function checklistGeometry(){
  const {box,line,finish}=paintedParts();
  box(navy,0,0,0,.25,.338,.014,.006);
  box(0xfffbed,0,0,.01,.223,.29,.006);
  box(steel,0,.145,.019,.114,.035,.01,.004);
  for(let i=0;i<6;i++){
    const y=.095-i*.036;
    box(0x618195,.017,y,.014,.131,.005,.001);
    box(steel,-.076,y,.014,.022,.021,.001);
    if(i<4)line(enamel,.003,[[-.083,y,.016],[-.075,y-.005,.016],[-.064,y+.012,.016]],4);
  }
  box(yellow,.103,-.016,.02,.009,.17,.009);
  return finish();
}

// Each crew holds its own transforms; all aircraft share two GPU buffers.
let cart,checklist,finish;
export function inspectionTools(){
  finish??=new T.MeshStandardMaterial({vertexColors:true,roughness:.48,metalness:.12});
  cart??=cartGeometry();
  checklist??=checklistGeometry();
  return {board:new T.Mesh(checklist,finish),chest:new T.Mesh(cart,finish)};
}

// The reel feeds the bench drill. Keep the slack on the bench side of
// the support and leave the walking space around the cockpit clear.
export function workshopEquipment() {
  const {paint,box,line,finish}=paintedParts();
  const orange=0xf06b25, cream=0xffebbd;
  // An uncovered half-built stabilizer on a low assembly jig. The ribs
  // share the spar and trailing strip instead of floating on the bench.
  const bx=-4.54,bz=-3.28;
  const ply=0xe0ac65;
  for (const s of [-1,1]) {
    for(const d of [-1,1]){
      box(navy,bx+s*.68,.37,bz+d*.30,.05,.74,.05);
      box(dark,bx+s*.68,.019,bz+d*.30,.072,.038,.072);
    }
    box(enamel,bx,.63,bz+s*.30,1.4,.075,.044);
    box(steel,bx+s*.68,.24,bz,.04,.04,.63);
  }
  box(ply,bx,.74,bz,1.57,.045,.81,.009);
  box(cream,bx,.766,bz,1.48,.009,.735);
  const rib=new T.Shape();
  rib.moveTo(-.33,0);
  rib.bezierCurveTo(-.46,.068,-.12,.15,.36,.009);
  rib.lineTo(.36,0);
  rib.closePath();
  for(const [z,y,r] of [[-.263,.037,.022],[-.044,.041,.03],[.096,.031,.018]]) {
    const hole=new T.Path();
    hole.absarc(z,y,r,0,Math.PI*2,true);
    rib.holes.push(hole);
  }
  const section=new T.ExtrudeGeometry(rib,{depth:.009,bevelEnabled:false,curveSegments:6}).rotateY(-Math.PI/2);
  for(let i=-4;i<=4;i++)paint(section.clone(),ply,bx+i*.162,.77,bz);
  box(ply,bx,.778,bz+.357,1.33,.016,.015);
  paint(new T.CylinderGeometry(.022,.022,1.43,12).rotateZ(Math.PI/2),dark,bx,.815,bz-.159);
  for (const s of [-1,1]) {
    box(steel,bx+s*.57,.747,bz-.398,.016,.14,.021);
    box(enamel,bx+s*.57,.815,bz-.357,.043,.03,.115);
    box(yellow,bx+s*.57,.728,bz-.44,.032,.033,.097,.008);
  }
  const x=-5.88,z=1.48;
  // Extension reel on a bent tube stand.
  line(navy,.023,[[x-.22,.28,z],[x-.22,.043,z-.18],[x-.22,.043,z+.18],
    [x+.22,.043,z+.18],[x+.22,.043,z-.18],[x+.22,.28,z]],22);
  const disk=(tint,r,width,offset)=>paint(
    new T.CylinderGeometry(r,r,width,24).rotateZ(Math.PI/2),tint,x+offset,.28,z);
  disk(orange,.189,.26,0);
  for(let i=-4;i<=4;i++)paint(new T.TorusGeometry(.187,.014,5,24).rotateY(Math.PI/2),orange,x+i*.028,.28,z);
  for(const side of [-1,1]) {
    disk(yellow,.235,.042,side*.149);
    disk(navy,.154,.02,side*.172);
    disk(steel,.101,.02,side*.19);
    for(const dz of [-.046,.046])box(dark,x+side*.204,.28,z+dz,.01,.033,.014);
  }
  line(navy,.02,[[x-.22,.28,z],[x-.21,.56,z],[x,.585,z],[x+.21,.56,z],[x+.22,.28,z]],20);
  box(dark,x,.585,z,.25,.059,.056,.013);
  line(orange,.016,[[x,.27,z+.195],[x-.06,.065,z+.27],[x-.29,.026,z+.39],
    [-6.9,.019,2.26],[-7.17,.019,2.91],[-6.41,.019,3.24],[-6.21,.019,2.69],
    [-6.78,.019,2.53],[-6.83,.019,3.17],[-5.58,.019,3.41],[-5.15,.019,4.11],[-5.09,.022,4.54],
    [-5.07,.055,4.73],[-5.03,.51,4.91],[-5.03,.86,5.32],[-5.04,1.11,5.33],
    [-5.2,1.7,5.08]],84);
  // A foam-lined case opened on the other side of the trestle.
  const caseX=-5.25, caseZ=-1.82;
  box(navy,caseX,.079,caseZ,.88,.158,.5,.025);
  box(dark,caseX,.16,caseZ,.8,.013,.436);
  line(steel,.019,[[caseX-.13,.096,caseZ-.25],[caseX-.102,.096,caseZ-.32],
    [caseX+.102,.096,caseZ-.32],[caseX+.13,.096,caseZ-.25]]);
  for(const s of [-1,1])box(yellow,caseX+s*.279,.127,caseZ-.258,.078,.068,.023);
  paint(new T.BoxGeometry(.88,.47,.062).rotateX(.27),enamel,caseX,.365,caseZ+.316);
  paint(new T.BoxGeometry(.8,.4,.016).rotateX(.27),navy,caseX,.365,caseZ+.274);
  for(const s of [-1,1])paint(new T.BoxGeometry(.065,.406,.021).rotateX(.27),steel,caseX+s*.28,.37,caseZ+.26);
  // Cordless driver, spare battery, tape and a short offcut of spar.
  box(yellow,caseX-.16,.207,caseZ+.071,.249,.102,.122,.024);
  box(enamel,caseX-.225,.206,caseZ-.055,.079,.079,.18,.016);
  box(navy,caseX-.22,.207,caseZ-.14,.144,.092,.076,.014);
  box(dark,caseX+.15,.205,caseZ-.108,.142,.082,.114,.014);
  paint(new T.CylinderGeometry(.043,.03,.075,10).rotateZ(Math.PI/2),dark,caseX,.208,caseZ+.07);
  box(steel,caseX+.079,.209,caseZ+.07,.09,.011,.011);
  paint(new T.TorusGeometry(.057,.024,8,18).rotateX(Math.PI/2),cream,caseX+.273,.193,caseZ+.075);
  paint(new T.CylinderGeometry(.049,.049,1.13,12).rotateZ(Math.PI/2).rotateY(-.23),dark,-4.64,.05,-1.21);
  for(const k of [-.47,.46])paint(new T.CylinderGeometry(.051,.051,.077,12)
    .rotateZ(Math.PI/2).rotateY(-.23),yellow,-4.64+k*Math.cos(.23),.05,-1.21+k*Math.sin(.23));
  const mesh=new T.Mesh(finish(),new T.MeshStandardMaterial({vertexColors:true,roughness:.6,metalness:.1}));
  mesh.receiveShadow=true;
  mesh.castShadow=true;
  return mesh;
}
