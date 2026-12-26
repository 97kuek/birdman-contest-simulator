// Build once on the workstation. Keep the head / chest scans unchanged.
import {readFile,writeFile} from 'node:fs/promises';
import {MeshoptSimplifier as simplifier} from 'meshoptimizer';
import {readAthlete} from '../../src/rendering/crew-study/carrier/mesh.js';
await simplifier.ready;
const file=await readFile(new URL('./athlete.bin',import.meta.url));
const {arm,leg}=readAthlete(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength));
function reduce({vertices,indices},limit){
  const [faces]=simplifier.simplify(Uint32Array.from(indices),Float32Array.from(vertices.flat()),3,limit*3,.04,['Regularize']);
  const [map,n]=simplifier.compactMesh(faces);
  const data=new Uint16Array(2+n*3+faces.length);
  data[0]=n;data[1]=faces.length/3;
  map.forEach((j,i)=>{if(j<n)data.set(vertices[i].map(x=>Math.round(x*10000)),2+j*3);});
  data.set(faces,2+n*3);
  return Buffer.from(data.buffer);
}
const size=mesh=>4+mesh.vertices.length*6+mesh.indices.length*2;
const scans=file.subarray(size(arm)+size(leg));
await writeFile(new URL('./squad.bin',import.meta.url),Buffer.concat([
  reduce(arm,660),reduce(leg,720),scans,reduce(arm,182),reduce(leg,220),
]));
