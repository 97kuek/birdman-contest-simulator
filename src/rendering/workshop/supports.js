import { handlingStation } from '../../domain/ren-wing.js';
import { BoxGeometry, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { paintedParts } from '../painted-parts.js';

// Support the exposed longitudinal tube ahead of and behind the foam shell.
// The two trestles are workshop props, not part of the flying model.
function renTrestles(model) {
  const {paint,box,finish}=paintedParts();
  const wood=0xe3af6d, endGrain=0xb37c45, pad=0x15384a, steel=0x527085;
  const beam=model.getObjectByName('drive-shaft-carbon');
  beam.geometry.computeBoundingBox();
  const bounds=beam.geometry.boundingBox.clone().applyMatrix4(beam.matrix);
  const bottom=model.position.y+bounds.min.y;
  const radius=(bounds.max.y-bounds.min.y)/2;
  // The long TT nose leaves 37 cm between the shell and the propeller's
  // swept volume. Centre a 32 cm foot in that gap for both airframes.
  for (const z of [-1.915,1.82]) {
    const base=bottom-.12;
    // Padded V jaws. Each sloping face is tangent to the round tube
    // with two millimetres of compression at the contact patches.
    const angle=Math.PI/4;
    const valley=bottom+radius-(radius-.002)/Math.cos(angle);
    box(wood,0,base,z,.32,.07,.145);
    box(wood,0,.54,z,.62,.067,.042);
    for(const side of [-1,1]) {
      const x=.37*side;
      box(wood,x,.054,z,.094,.073,.32,.006);
      for(const dz of [-.111,.111]) box(pad,x,.014,z+dz,.103,.028,.083,.004);
      const span=base-.084;
      const rake=Math.atan2(.274,span);
      paint(new BoxGeometry(.069,Math.hypot(.274,span),.075).rotateZ(side*rake),wood,
        .233*side,.084+span/2,z);
      box(endGrain,x,.116,z,.084,.076,.091);
      for(const [y,dx] of [[.54,.287],[base,.098]]) {
        for(const face of [-1,1])box(steel,side*dx,y,z+face*(y===base?.074:.041),.022,.022,.009);
      }
      box(endGrain,.094*side,base+.069,z,.077,.076,.125);
      for(const [color,depth,offset] of [[wood,.034,.028],[pad,.013,.0065]]) {
        paint(new BoxGeometry(.14,depth,.138).rotateZ(side*angle),color,
          side*(.07+offset)*Math.SQRT1_2,valley+(.07-offset)*Math.SQRT1_2,z);
      }
    }
  }
  const mesh=new Mesh(finish(),new MeshStandardMaterial({vertexColors:true,roughness:.69}));
  mesh.name='ren-beam-stands';
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}

// Intersect the unloaded skin with the centre plane of each padded saddle.
// Sampling the nearest vertex misses the inboard panels of long spars.
// getVertexPosition also includes the design preview's bend and twist.
function seat(meshes, bayInverse, x, centre, halfDepth) {
  const point = new Vector3(), local = new Matrix4();
  let y = Infinity, z;
  for (const mesh of meshes) {
    const {index,attributes} = mesh.geometry;
    const count = index?.count ?? attributes.position.count;
    local.multiplyMatrices(bayInverse,mesh.matrixWorld);
    // Neither bending nor twisting moves vertices sideways. Avoid expanding
    // every GLB triangle on each drag when it misses this lateral station.
    const axis=local.elements;
    const aligned=axis[4]===0 && axis[8]===0;
    const id=i=>index?index.getX(i):i;
    const lateral=i=>attributes.position.getX(id(i))*axis[0]+axis[12];
    const vertex=i=>mesh.getVertexPosition(id(i),point).applyMatrix4(local);
    for (let i=0;i<count;i+=3) {
      // Reuse a single scratch vertex while dragging the design controls.
      if(aligned && (lateral(i)<=x)===(lateral(i+1)<=x) && (lateral(i)<=x)===(lateral(i+2)<=x))continue;
      vertex(i+2);
      let ax=point.x, ay=point.y, az=point.z;
      for (let k=0;k<3;k++) {
        const b=vertex(i+k);
        if ((ax<=x)!==(b.x<=x)) {
          const t=(x-ax)/(b.x-ax);
          const h=ay+t*(b.y-ay), depth=az+t*(b.z-az);
          if (h<y && Math.abs(depth-centre)<=halfDepth) { y=h; z=depth; }
        }
        ax=b.x; ay=b.y; az=b.z;
      }
    }
  }
  return z==null ? null : {y,z};
}

function supportPoints(model,bay) {
  model.updateWorldMatrix(true,true);
  const inverse=new Matrix4().copy(bay.matrixWorld).invert();
  const panels=[], belly=[];
  const wing=model.getObjectByName('main-wing');
  wing?.traverseVisible(o=>{ if(o.isMesh && o.material.name!=='wire')panels.push(o); });
  model.traverseVisible(o=>{
    if(o.isMesh && /^(pilot-pod|qx-cowling|qx-cowling-details-trim)$/.test(o.name))belly.push(o);
  });
  const wingFrame=new Matrix4().multiplyMatrices(inverse,wing?.matrixWorld??model.matrixWorld);
  const pod=model.getObjectByName('pilot-pod');
  const bodyFrame=new Matrix4().multiplyMatrices(inverse,pod?.matrixWorld??model.matrixWorld);
  const contact=(parts,frame,x,z,depth,centred=false)=>{
    const point=new Vector3(x,0,z).applyMatrix4(frame);
    const underside=seat(parts,inverse,point.x,point.z,depth);
    return underside && {x:point.x,y:underside.y,z:centred ? point.z : underside.z};
  };
  const powered=!!model.userData.rollingClearance;
  const station=powered ? handlingStation+.85 : Math.min(5.4,(model.userData.wingSpan??26)*.28);
  return [
    // At the outer saddle the film's trailing edge can be the lowest
    // point. Centre the 94 cm pad under the spar, not the trailing edge.
    ...[-station,station].map(x=>contact(panels,wingFrame,x,0,powered ? .47 : 1,powered)),
    contact(belly,bodyFrame,0,pod?0:-.6,.42)
  ];
}

export function fitStands(bay,stands) {
  let previous, revision, trestles;
  const priorPose=new Matrix4();
  return (model,key) => {
    model.updateMatrix();
    if (model===previous && revision===key && priorPose.equals(model.matrix)) return;
    priorPose.copy(model.matrix);
    previous=model; revision=key;
    if(model.userData.rollingClearance && !trestles) {
      trestles=renTrestles(model);
      bay.add(trestles);
    }
    if(trestles) {
      trestles.visible=!!model.userData.rollingClearance;
      trestles.position.set(model.position.x,0,model.position.z);
      trestles.rotation.y=model.rotation.y;
    }
    supportPoints(model,bay).forEach((point,i)=>{
      const stand=stands[i];
      stand.visible=!!point;
      if(!point)return;
      stand.position.set(point.x,0,point.z);
      // Compress the foam by 4 mm. Its unscaled top is .99 + .05 / 2.
      stand.scale.y=(point.y+.004)/1.015;
      stand.updateMatrixWorld(true);
    });
  };
}
