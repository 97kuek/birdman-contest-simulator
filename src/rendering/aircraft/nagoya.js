import { halfSpan } from '../../domain/ren-wing.js';
import { bindFlaperons } from './nagoya-flaperon.js';
import { fitCantilever } from './nagoya-spar.js';
import { fitCords } from './nagoya-cord.js';
import { fitCabin } from './nagoya-cabin.js';
import { fitTail } from './nagoya-tail.js';

export function fitNagoya(model) {
  model.name='名大TT';
  const wing=model.getObjectByName('main-wing');
  wing.scale.x=model.userData.wingSpan/(2*halfSpan);
  fitCantilever(wing);
  const probes=fitCabin(model);
  const cords=fitCords(model);
  fitTail(model);
  const materials=new Map();
  wing.traverse(part=>{
    if(part.name!=='wing-panel')return;
    const source=part.material;
    if(!materials.has(source)){
      const paint=source.clone();
      paint.color.setHex(source.name==='film'?0xe6f0ed:0xfbfbf6);
      materials.set(source,paint);
    }
    part.material=materials.get(source);
  });
  const flaps=bindFlaperons(wing);
  const pose=model.userData.poseMechanisms;
  model.userData.poseMechanisms=sample=>{
    pose(sample);
    probes(sample.wing);
    cords(sample);
    flaps(sample);
  };
  model.userData.poseMechanisms({});
}
