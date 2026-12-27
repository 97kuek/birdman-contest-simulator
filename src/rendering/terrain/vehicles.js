import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { addShoreDetail } from './scenery-lod.js';

// Loft cross-sections along the bonnet, cabin and stern rather than scaling
// the same box. Static geometry is combined into one draw for the whole quay.
export function vehicles(group, compact) {
  const xyz=[], rgb=[], faces=[], tint=new Color(), normal=new Vector3(), edge=new Vector3();
  const sun=new Vector3(-.87,.395,-.214);
  function shape(x,y,z,a) {
    const c=Math.cos(a),s=Math.sin(a);
    function point(u,h,v) { return new Vector3(x+c*u-s*v,y+h,z+s*u+c*v); }
    function quad(p,q,r,t,color) {
      normal.subVectors(q,p).cross(edge.subVectors(t,p)).normalize();
      const exposure=.61+.48*Math.max(0,normal.dot(sun))+.32*normal.y;
      tint.setHex(color).multiplyScalar(exposure);
      const start=xyz.length/3;
      faces.push(start,start+1,start+2,start,start+2,start+3);
      for(const v of [p,q,r,t]) {
        xyz.push(v.x,v.y,v.z);
        rgb.push(tint.r,tint.g,tint.b);
      }
    }
    // Each horizontal ring has cropped corners.
    function loft(levels) {
      let prev;
      for(const [h,w,rear,front,cut,color] of levels) {
        const row=[[w-cut,front],[w,front-cut],[w,rear+cut],[w-cut,rear],
          [cut-w,rear],[-w,rear+cut],[-w,front-cut],[cut-w,front]].map(([u,v])=>point(u,h,v));
        if(prev) for(let j=0;j<8;j++) quad(prev[j],prev[(j+1)%8],row[(j+1)%8],row[j],color);
        prev=row;
      }
      const color=levels.at(-1)[5];
      quad(prev[0],prev[3],prev[4],prev[7],color);
      quad(prev[0],prev[1],prev[2],prev[3],color);
      quad(prev[4],prev[5],prev[6],prev[7],color);
    }
    function wheels() {
      for(const side of [-1,1]) for(const v of [-1.36,1.39]) {
        const wheel=(u,r,angle)=>point(u*side,.32+r*Math.sin(angle),v+r*Math.cos(angle));
        const steps=compact?6:8;
        for(let i=0;i<steps;i++) {
          const a=i*2*Math.PI/steps,b=a+2*Math.PI/steps;
          quad(wheel(.96,.32,a),wheel(.96,.32,b),wheel(.69,.32,b),wheel(.69,.32,a),0x171c23);
          quad(wheel(.96,.32,a),wheel(.96,.18,a),wheel(.96,.18,b),wheel(.96,.32,b),0x21242a);
          if(i%2===0){
            const c=b+2*Math.PI/steps;
            quad(wheel(.96,.18,a),wheel(.96,0,a),wheel(.96,.18,c),wheel(.96,.18,b),0xa1a6a6);
          }
        }
      }
    }
    return {loft,wheels};
  }
  return {
    car(x,y,z,a,color,tall) {
      const {loft,wheels}=shape(x,y,z,a);
      const h=tall?1.82:1.42, rear=tall?-2.02:-1.53;
      loft([[.16,.75,-2.08,2.1,.19],[.3,.92,-2.21,2.22,.18,0x363b44],
        [.69,.94,-2.22,2.21,.21,color],[.89,.9,-2.09,tall?1.99:1.53,.16,color]]);
      loft([[.89,.88,-2.07,tall?1.97:1.51,.16],[h,.76,rear,.83,.13,0x43596c],
        [h+.075,.74,rear+.05,.8,.14,color]]);
      wheels();
    },
    boat(x,z,a) {
      const {loft}=shape(x,0,z,a);
      loft([[-.34,.64,-2.1,2.65,.54],[.26,1,-2.92,2.85,.59,0xe4e6e3],
        [.45,1.07,-3,2.92,.64,0x194064],[.88,1.13,-3.15,2.98,.62,0xfdf8ed],
        [.96,1.14,-3.18,2.97,.62,0x43545d]]);
      loft([[.96,.85,-1.84,.47,.18],[1.29,.81,-1.74,.45,.14,0xe8ebec],
        [1.86,.71,-1.35,.38,.14,0x3c5864]]);
    },
    finish() {
      const geometry=new BufferGeometry();
      geometry.setAttribute('position',new Float32BufferAttribute(xyz,3));
      geometry.setAttribute('color',new Float32BufferAttribute(rgb,3));
      geometry.setIndex(faces);
      const surface=new MeshBasicMaterial({vertexColors:true,side:DoubleSide});
      surface.userData.lakeHaze=true;
      const mesh=new Mesh(geometry,surface);
      mesh.name='Matsubara parked cars and launches';
      addShoreDetail(group,mesh,2.61);
    },
  };
}
