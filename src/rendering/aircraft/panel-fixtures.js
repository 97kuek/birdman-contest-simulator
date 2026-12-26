import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// Local millimetres. The original glass is 149 × 74.5 with its front at z=0.
// Wrap the rails and the display in the same moulded shell. One draw call.
function fixtures(){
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
    finish(new RoundedBoxGeometry(w,h,d,3,r).translate(0,y,z),color);
  }
  function rail(points,r){
    const path=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)));
    finish(new T.TubeGeometry(path,16,r,12),blue);
  }
  rail([[0,-36,-16],[0,-78,-11],[0,-187,-11]],7);
  rail([[-145,-130,0],[-96,-158,-7],[0,-187,-11],[96,-158,-7],[145,-130,0]],6.5);
  shell(blue,164,89,30,14,0,-21);
  shell(mint,166,91,22,11,0,-15);
  shell(white,166,91,18,9,0,-9.45);
  shell(mint,24,8,18,4,-52,-12);
  shell(blue,28,18,20,6,-184,-9);
  const g=mergeGeometries(pieces);
  g.scale(.001,.001,.001);
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.61}));
  mesh.name='Glider display';
  return mesh;
}
let shared;
export function panelFixtures(){
  shared??=fixtures();
  return shared.clone();
}
