import * as T from 'three';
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
  for(let i=0;i<4;i++){
    const y=.582-i*.124;
    box(enamel,0,y,.2,.66,.115,.019,.008);
    box(dark,0,y+.023,.212,.617,.032,.016);
    box(steel,0,y+.033,.221,.628,.015,.022);
    box(0xfdf4dc,-.205,y-.023,.212,.143,.033,.003);
    box(i%2?0xff7055:yellow,-.26,y-.023,.214,.026,.033,.003);
    box(navy,-.194,y-.023,.214,.074,.006,.003);
  }
  line(steel,.015,[[.348,.592,-.135],[.442,.592,-.135],[.442,.592,.135],[.348,.592,.135]],14);
  box(dark,0,.687,0,.77,.058,.442,.018);
  box(0x476678,0,.716,0,.727,.012,.396);
  for(const side of [-1,1]){
    box(steel,0,.726,.205*side,.72,.012,.015);
    box(steel,side*.369,.726,0,.012,.012,.41);
  }
  // Two drivers on the foam insert, ferrules and exposed steel shafts.
  for(const side of [-1,1]){
    const x=.173*side;
    paint(new T.CylinderGeometry(.022,.028,.144,10).rotateX(Math.PI/2),side===1?yellow:0xff6844,x,.748,.09);
    paint(new T.CylinderGeometry(.026,.026,.035,10).rotateX(Math.PI/2),dark,x,.748,.031);
    paint(new T.CylinderGeometry(.006,.006,.155,8).rotateX(Math.PI/2),steel,x,.748,-.063);
    for(const z of [.069,.098,.127]) paint(new T.TorusGeometry(.026,.0025,4,10),dark,x,.748,z);
  }
  // Roll of masking tape, caliper with sliding jaw, and socket rail.
  paint(new T.TorusGeometry(.061,.02,8,18).rotateX(Math.PI/2),0xffde85,-.037,.745,-.059);
  box(steel,-.036,.731,.079,.21,.012,.019);
  for(const x of [-.125,-.045])box(steel,x,.736,.112,.013,.019,.077);
  box(dark,-.048,.744,.081,.047,.015,.041);
  for(let j=0;j<5;j++)paint(new T.CylinderGeometry(.022,.022,.044,8),steel,.278,.744,.13-j*.065);
  return finish();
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
