import { BufferGeometry, Float32BufferAttribute } from 'three';

// Rows in millimetres: axial coordinate, radii, depth and lateral offsets, shading.
export function jointSurface(rows, folds=0, count=20, build=1) {
  const xyz = [], index = [], lights = [];
  rows.forEach(([y,w,d,z=0,x=0,light=1],j) => {
    for (let i=0; i<count; i++) {
      const a = 2*Math.PI*i/count;
      const wave = Math.sin(a*5 + y*.031) + .55*Math.cos(a*8 - y*.046);
      const crease = folds*wave;
      xyz.push(x + (w*build + crease)*Math.cos(a), y, z+(d+crease)*Math.sin(a));
      lights.push(light*(1 + .026*crease + .045*Math.cos(a*2)));
      if (!j) continue;
      const k = j*count+i, next = j*count+(i+1)%count;
      index.push(k-count,k,next, k-count,next,next-count);
    }
  });
  const last = (rows.length-1)*count;
  for (let i=1;i<count-1;i++) index.push(0,i,i+1,last,last+i+1,last+i);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(xyz,3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, lights, xyz };
}
