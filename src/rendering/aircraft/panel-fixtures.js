import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// Local millimetres. The original glass is 149 × 74.5 with its front at z=0.
// Wrap the rails and the display in the same moulded shell. One draw call.
function fixtures(gps){
  const pieces=[];
  const white=0xf6ffff,blue=0x123858,mint=0x13d6c0;
  function finish(g,color){
    const attr=new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
    const c=new T.Color(color);
    for(let i=0;i<attr.count;i++)attr.setXYZ(i,c.r,c.g,c.b);
    g.setAttribute('color',attr);
    g.deleteAttribute('uv');
    pieces.push(g.index?g:mergeVertices(g));
  }
  function shell(color,w,h,d,r,y,z){
    finish(new RoundedBoxGeometry(w,h,d,gps?2:3,r).translate(0,y,z),color);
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
    shell(blue,108,169,22,11,0,-15);
    shell(mint,106,167,16,8,0,-9);
    shell(white,103,164,10,5,0,-4.8);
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
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.61}));
  mesh.name=gps?'GPS display':'Glider display';
  return mesh;
}
const panels=new Map();
export function panelFixtures(gps=false){
  if(!panels.has(gps))panels.set(gps,fixtures(gps));
  return panels.get(gps).clone();
}
