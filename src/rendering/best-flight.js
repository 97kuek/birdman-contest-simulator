import { distanceCourse } from './distance-course.js';
import * as THREE from 'three';
import { ghostAt } from '../domain/ghost-pose.js';

// A low-contrast translucent sail follows the stored path. Never place a
// full-size ghost through the pilot's head when two paths coincide.
export function createBestFlight(facility, path, launch, best, match, lake) {
  const course=distanceCourse(facility,launch,best,match,lake);
  const wing = new THREE.MeshBasicMaterial({color:0xb5f8ff, transparent:true, depthWrite:false, side:THREE.DoubleSide});
  const ghost = new THREE.Group();
  ghost.name='best-flight';
  function part(w,h,d,x,y,z,roll=0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),wing);
    mesh.position.set(x,y,z);
    mesh.rotation.z = roll;
    ghost.add(mesh);
  }
  if (path) {
    part(14,.105,1.05,0,.45,0);
    for (const side of [-1,1]) part(5,.085,.73,side*9.45,.85,0,side*.16);
    part(.15,.16,7,0,.13,2.45);
    part(3.6,.09,.69,0,.4,5.8);
    part(.08,1.4,.86,0,.65,5.9);
    part(.63,1.02,2,0,-.1,-.24);
  }
  ghost.visible=false;
  facility.add(ghost);
  return {
    update(s,view) {
      course.update(s,view);
      const pose=path && ghostAt(path.points,s.t);
      ghost.visible=false;
      if (!pose) return;
      const [,x,y,z,heading,pitch,bank]=pose;
      const separation=Math.hypot(x-s.right,y-s.height,z-s.forward);
      wing.opacity=.32*THREE.MathUtils.smoothstep(separation,view==='pilot'?3:.7,view==='pilot'?9:4);
      ghost.visible=wing.opacity>.01;
      ghost.position.set(x,y,-z);
      ghost.rotation.set(pitch,-heading,-bank,'YXZ');
    },
    dispose() {
      course.dispose();
      ghost.removeFromParent();
      ghost.traverse(o => { if(o.isMesh) o.geometry.dispose(); });
      wing.dispose();
    },
  };
}
