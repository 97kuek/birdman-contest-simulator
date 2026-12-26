import {squad} from './squad.js';
import {readAthlete} from './mesh.js';

export async function prepareSquad(){
  const response=await fetch(new URL('../../../../study/carrier/squad.bin',import.meta.url));
  if(!response.ok)throw Error('Missing Quaternius mesh');
  return squad(readAthlete(await response.arrayBuffer()));
}
