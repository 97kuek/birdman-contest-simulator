import {readFile} from 'node:fs/promises';
import {readModel} from '../../analysis/model-fixture.js';
import {createCrewMembers} from '../../src/rendering/crew-model.js';
import {dressTeam} from '../../src/rendering/crew-study/team.js';
import {squad} from '../../src/rendering/crew-study/carrier/squad.js';
import {readAthlete} from '../../src/rendering/crew-study/carrier/mesh.js';

const ground=await readModel('ground-crew.glb');
const file=await readFile(new URL('./squad.bin',import.meta.url));
const data=readAthlete(file.buffer.slice(file.byteOffset,file.byteOffset+file.length));
for(const [label,dress] of [['current',dressTeam],['desktop',squad(data,false).dressTeam],['phone',squad(data,true).dressTeam]]){
  for(const n of [3,11]){
    const members=createCrewMembers(ground,'ryukai',n);
    const t=performance.now();
    dress(members,'ryukai');
    const elapsed=Math.round(performance.now()-t);
    let triangles=0,shadows=0,draws=0;
    for(const {root} of members)root.traverse(p=>{
      if(!p.isMesh||!p.layers.mask)return;
      triangles+=p.geometry.index.count/3;
      if(p.castShadow)shadows++;
      draws++;
    });
    console.log(label,n,{triangles,draws,shadows,elapsed});
  }
}
