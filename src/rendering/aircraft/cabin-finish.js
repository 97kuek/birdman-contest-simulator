import { Float32BufferAttribute, LatheGeometry, Vector2, Vector3 } from 'three';

// A common spinner cuff covers the scalloped intersection between the
// moulded nose and the carbon tube. Millimetres aft of the blade pivot,
// then radius. The seal and the tapered bearing seat share the sill draw.
export function spinnerCuff(paint, stripe) {
  const sleeve=(tint,...stations)=>{
    const profile=stations.map(([z,r])=>new Vector2(r*.001,z*.001));
    const shell=new LatheGeometry(profile,20).rotateX(Math.PI/2);
    paint(shell,tint,0,1.375,-2.18);
  };
  sleeve(0xf8f7ee,[-52,57],[-40,60],[-22,61]);
  sleeve(stripe,[-22,61],[2,61]);
  sleeve(0xf8f7ee,[2,61],[32,61],[39,59]);
  sleeve(0x253648,[39,59],[46,59]);
  sleeve(0xbacbd1,[46,59],[49,62],[61,62],[66,60]);
  sleeve(0x465362,[66,60],[107,57],[112,52]);
}

// Smooth the light across the joints of adjacent moulds. Keep the original
// vertices (and their order): the contact hull reads the same positions.
export function finishShell(geometry) {
  const {position}=geometry.attributes;
  const normals=new Map(), shared=[];
  for(let i=0;i<position.count;i++) {
    const key=[position.getX(i),position.getY(i),position.getZ(i)].map(v=>Math.round(v*1e5)).join(',');
    if(!normals.has(key)) normals.set(key,new Vector3());
    shared.push(normals.get(key));
  }
  const a=new Vector3(), b=new Vector3(), c=new Vector3();
  const faces=geometry.index.array;
  for(let i=0;i<faces.length;i+=3) {
    const x=faces[i], y=faces[i+1], z=faces[i+2];
    a.fromBufferAttribute(position,x);
    b.fromBufferAttribute(position,y).sub(a);
    c.fromBufferAttribute(position,z).sub(a);
    const face=b.cross(c);
    shared[x].add(face);
    shared[y].add(face);
    shared[z].add(face);
  }
  for(const normal of normals.values())normal.normalize();
  const normal=new Float32BufferAttribute(new Float32Array(position.count*3),3);
  const color=new Float32BufferAttribute(new Float32Array(position.count*3),3);
  for(const [i,n] of shared.entries()) {
    normal.setXYZ(i,n.x,n.y,n.z);
    // Soft cool bounce on the underside, warm white at the crown.
    const shade=Math.max(0,.23-.77*n.y);
    color.setXYZ(i,1-.31*shade,1-.19*shade,1-.10*shade);
  }
  geometry.setAttribute('normal',normal);
  geometry.setAttribute('color',color);
  return geometry;
}

// Tint the lateral film more than the roof. Leave the front clear and keep
// the cockpit's original opacity. A single transparent pass per canopy.
export function finishGlazing(piece) {
  const {normal}=piece.geometry.attributes;
  const color=new Float32BufferAttribute(new Float32Array(normal.count*3),3);
  for(let i=0;i<normal.count;i++) {
    const edge=normal.getX(i)**4;
    color.setXYZ(i,1-.55*edge,1-.22*edge,1-.05*edge);
  }
  piece.geometry.setAttribute('color',color);
  piece.material.vertexColors=true;
  piece.material.forceSinglePass=true;
}
