import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// Stamp the shelf once, independently of the live LCD. Only the plate
// uses the painted area. All other vertices sample a white corner.
function nameplate(nagoya) {
  const canvas=globalThis.document?.createElement('canvas');
  if(!canvas)return null;
  canvas.width=512; canvas.height=128;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';
  ctx.fillRect(0,0,512,128);
  ctx.fillStyle='#102634';
  ctx.fillRect(0,0,512,120);
  ctx.fillStyle='#fffef2';
  ctx.font='800 92px "Hiragino Sans", "Yu Gothic", sans-serif';
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.fillText(nagoya?'名大TT':'聯',224,60,394);
  if(!nagoya) {
    ctx.fillStyle='#ef4b43';
    ctx.fillRect(38,39,96,17);
    ctx.fillRect(314,39,96,17);
    ctx.fillStyle='#ffb33e';
    ctx.fillRect(38,62,96,10);
    ctx.fillRect(314,62,96,10);
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  return map;
}

// Local millimetres. The original glass is 149 × 74.5 with its front at z=0.
// Wrap the rails and the display in the same moulded shell. One draw call.
function fixtures(gps, nagoya){
  const pieces=[];
  const map=gps ? nameplate(nagoya) : null;
  const white=0xf6ffff,blue=0x123858,mint=0x13d6c0;
  function finish(g,color,printed=false){
    const attr=new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
    const c=new T.Color(color);
    for(let i=0;i<attr.count;i++)attr.setXYZ(i,c.r,c.g,c.b);
    g.setAttribute('color',attr);
    if(!map)g.deleteAttribute('uv');
    else if(printed){
      const uv=g.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*.875,.125+uv.getY(i)*.875);
    } else g.attributes.uv.array.fill(0);
    pieces.push(g.index?g:mergeVertices(g));
  }
  function shell(color,w,h,d,r,y,z,segments=gps?2:3){
    finish(new RoundedBoxGeometry(w,h,d,segments,r).translate(0,y,z),color);
  }
  function rail(points,r){
    const path=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)));
    finish(new T.TubeGeometry(path,gps?6:16,r,gps?8:12),blue);
  }
  if (gps) {
    // Laminated plywood shelf and two thin triangular cheeks between
    // the knees. No crossbar or rail spans either pedal lane.
    const birch=0xffd797, ply=0xa5693b;
    shell(birch,76,5,38,2,-87,-19);
    finish(new T.BoxGeometry(75,1,38.5).translate(0,-88,-19),ply);
    finish(new T.BoxGeometry(76,162,4).translate(0,-5,-28),birch);
    for (const side of [-1,1]) {
      const cheek=new T.Shape();
      cheek.moveTo(-88,-36);
      cheek.lineTo(-88,1);
      cheek.lineTo(-175,-39);
      cheek.lineTo(-175,-53);
      cheek.closePath();
      const plate=new T.ExtrudeGeometry(cheek,{depth:4,bevelEnabled:false});
      // Profile coordinates are (height, depth), extrusion runs sideways.
      plate.applyMatrix4(new T.Matrix4().makeBasis(new T.Vector3(0,1,0),new T.Vector3(0,0,1),new T.Vector3(1,0,0)));
      finish(plate.translate(side*14-2,0,0),birch);
      finish(new T.CylinderGeometry(2.4,2.4,1.4,8).rotateX(Math.PI/2).translate(side*14,-95,-2),ply);
    }
    finish(new T.BoxGeometry(38,5,19).translate(0,-175,-46),ply);
    // The pod stripe and amber piping on Ren, the white pod and blue
    // propeller on Nagoya. The dark gasket sits behind the glass at z=1.5.
    const graphite=0x182f3c;
    shell(graphite,108,169,22,11,0,-15);
    shell(nagoya?0x067aca:0xce3840,107,168,16,8,0,-8.7);
    shell(nagoya?0xf9fbf8:0x204562,101,162,10,nagoya?1.8:2.6,0,-4.8);
    shell(graphite,95,156,6,3,0,-2.2,1);
    // The lower fascia overlaps the plywood shelf and stays between
    // the pedal paths. Recessed hex sockets catch the light on a bank.
    shell(0x102634,76,17,4,2,-88.5,.2,1);
    function screw(x,y,z){
      finish(new T.CylinderGeometry(1.55,2.15,1.05,8).rotateX(Math.PI/2).translate(x,y,z+.1),0xc1c8c7);
      finish(new T.CircleGeometry(.89,6).translate(x,y,z+.72),graphite);
    }
    for(const side of [-1,1]) {
      for(const y of [-78.3,78.3])screw(side*47.6,y,.2);
      screw(side*33,-88.5,2.2);
    }
    if(map)finish(new T.PlaneGeometry(56,14).translate(0,-88.5,2.4),0xffffff,true);
  } else {
    rail([[0,-36,-16],[0,-78,-11],[0,-187,-11]],7);
    rail([[-145,-130,0],[-96,-158,-7],[0,-187,-11],[96,-158,-7],[145,-130,0]],6.5);
    shell(blue,164,89,30,14,0,-21);
    shell(mint,166,91,22,11,0,-15);
    shell(white,166,91,18,9,0,-9.45);
    shell(mint,24,8,18,4,-52,-12);
    shell(blue,28,18,20,6,-184,-9);
  }
  const g=mergeGeometries(pieces);
  g.scale(.001,.001,.001);
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({map,vertexColors:true,roughness:.61}));
  mesh.name=gps?'GPS display':'Glider display';
  return mesh;
}
const panels=new Map();
export function panelFixtures(gps=false, aircraftId='ren'){
  const key=gps ? aircraftId : 'glider';
  if(!panels.has(key))panels.set(key,fixtures(gps,aircraftId==='nagoya'));
  return panels.get(key).clone();
}
