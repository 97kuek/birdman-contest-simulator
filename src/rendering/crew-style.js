import * as team from './crew-study/team.js';
import { prepareSquad } from './crew-study/carrier/load.js';

const study=import.meta.env?.DEV && new URLSearchParams(location.search).get('crew');
export let crewStyle=study==='classic' ? null : team;

export async function prepareCrewStyle(){
  if(!crewStyle || study==='legacy')return;
  try {
    crewStyle=await prepareSquad();
  } catch(error) {
    // A missing mesh should not keep the player in the loading screen.
    console.warn('チームモデルを読み込めないため旧モデルを使用します',error);
  }
}
