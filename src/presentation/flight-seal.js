import { trialFor } from '../domain/time-trial.js';

const trialPrint = new URL('./trial-seal.webp', import.meta.url).href;
const symbols = {
  hairpin:'M13 41V24a17 15 0 0 1 34 0v6h7L44 43 33 30h8v-6a11 9 0 0 0-22 0v17Z',
  sprint:'M31 11H47L35 24H46L21 44 28 30H18Z',
  rival:'M12 38 24 15H29L21 38ZM25 38 35 20H49L39 38ZM33 34H37L42 24H38ZM35 16V11H54L51 16Z',
  first:'M9 27 29 20 31 12 34 12 35 20 55 27 55 30 34 26 33 38 39 41 39 43H25V41L31 38 30 26 9 30Z',
  winner:'M20 15H44V18H51Q51 31 41 31L37 35H34V39H41V43H23V39H30V35L23 31Q13 31 13 18H20ZM20 21H16Q17 26 21 27ZM44 21 43 27Q47 26 48 21Z',
  allTime:'M12 20 24 28 32 13 40 28 52 20 46 36H18ZM19 39H45V43H19Z',
  custom:'M12 41 14 32 33 13 40 20 21 39ZM36 11 39 8 46 15 43 18ZM29 42 48 23V42ZM38 38H44V32Z',
  storm:'M18 31C7 30 10 18 19 18 24 8 39 9 43 20 53 18 57 31 47 31ZM20 34H25L20 42H15ZM31 34H36L31 42H26ZM42 34H47L42 42H37Z',
  skim:'M10 30 28 27 34 16H38L36 27 54 31 54 34 34 32 31 39H27L28 32 10 33ZM12 38H22V41H12ZM36 38H52V41H36Z',
  hard:'M12 24H37C45 24 45 12 37 12Q30 12 30 19H34Q35 14 39 17 41 20 37 20H12ZM9 31H48Q56 31 54 23 51 16 45 21L47 24Q51 22 51 26L48 27H9ZM15 34H37Q46 34 44 42L40 42Q41 38 37 38H15Z',
  compact:'M10 17H13V39H10ZM51 17H54V39H51ZM16 29 28 24 30 16H34L36 24 48 29V33L34 30V40H30V30L16 33Z',
  light:'M12 42 35 21 17 33Q20 13 51 11L46 23 37 27H44Q36 39 22 37L15 44Z',
  improve:'M10 39 24 25 31 32 44 19H35V14H53V32H48V23L31 40 24 33 14 43Z',
  night:'M35 11A16 16 0 1 0 49 33A15 15 0 0 1 35 11ZM44 13 46 19 52 21 46 23 44 29 42 23 36 21 42 19Z',
};
symbols.ringFirst='M32 12a15 15 0 1 0 .01 0M32 17a10 10 0 1 0 .01 0';
symbols.center=symbols.ringFirst+'M32 22a5 5 0 1 0 .01 0';
symbols.surface='M9 32Q15 25 21 31T33 31T45 31T57 31V36Q51 30 45 36T33 36T21 36T9 36ZM12 25 31 15 47 20 34 23 25 21Z';
const medals={'ring-easy':'#ae5826','ring-normal':'#47688b','ring-hard':'#b07e00'};
const distance={hundred:100,two:200,three:300,four:400};
export function seal(id) {
  if (id.startsWith('trial-')) {
    const metres = trialFor(id).length / 2;
    return '<i class="seal" aria-hidden="true"><svg viewBox="0 0 64 64" fill="#007575">' +
      '<image href="'+trialPrint+'" width="64" height="64"/>' +
      '<text x="32" y="42" font-weight="900" font-size="21" text-anchor="middle" letter-spacing="-1">'+metres+'</text></svg></i>';
  }
  const tint=medals[id] || ({winner:'#ac5618',allTime:'#ac5618',night:'#4253a4',storm:'#006995',hard:'#006995',three:'#c74726',four:'#c74726'})[id] || '#007b7c';
  const mark=medals[id] ? '<path d="M18 10H27L32 19L37 10H46L36 25H28Z"/><circle cx="32" cy="32" r="10" fill="none" stroke="currentColor" style="color:'+tint+'" stroke-width="5"/>' : distance[id]
    ? '<text x="32" y="37" font-weight="900" font-size="23" text-anchor="middle" letter-spacing="-1">'+distance[id]+'</text>'
    : '<path fill-rule="evenodd" d="'+symbols[id]+'"/>';
  return '<i class="seal" aria-hidden="true"><svg viewBox="0 0 64 64" fill="'+tint+'">'+
    '<circle cx="32" cy="32" r="29.5" stroke="'+tint+'" stroke-width="3" fill="white"/>'+mark+
    '<path d="M10 44Q22 50 35 46T54 44Q39 61 10 44Z"/></svg></i>';
}
