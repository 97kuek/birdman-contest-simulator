import { RAMP_LENGTH } from '../domain/launch.js';
import { deckRun } from './launch-deck.js';

// All measurements are in the authored deck frame. The transformed gangway,
// mirrored camera and normal camera must agree on the position of each joint.
const common = `
  varying vec3 vDeck;
  float grainHash(vec2 p) {
    vec3 h=fract(p.xyx*vec3(.1031,.1030,.0973));
    h+=dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
  }
  float grainField(vec2 p){
    vec2 q=floor(p),t=smoothstep(vec2(0.),vec2(1.),fract(p));
    return mix(mix(grainHash(q),grainHash(q+vec2(1.,0.)),t.x),
               mix(grainHash(q+vec2(0.,1.)),grainHash(q+1.),t.x),t.y);
  }
`;
const timber = `
  // 18 planks across four metres. The two exposed screws at either end
  // sit inside the bevel and leave a darker ring around the countersink.
  vec2 pitch=vec2(4./18.,4.);
  vec2 cell=fract(p/pitch)*pitch;
  vec2 margin=min(cell,pitch-cell);
  float end=min(margin.x,margin.y);
  float bevel=1.-smoothstep(.003,.009+px,end);
  float knot=grainField(p*vec2(8.,.75));
  float wood=grainField(vec2(p.x*95.+knot*7.,p.y*2.6));
  float fibres=(wood-.5)*.15*(1.-smoothstep(.006,.024,px))+(knot-.5)*.08;
  vec2 screw=margin-vec2(.044,.068);
  float r=length(screw);
  float visible=1.-smoothstep(.006,.021,px);
  float metal=(1.-smoothstep(.005,.008+px,r))*visible;
  float recess=(1.-smoothstep(.008,.014+px,r))*visible;
  diffuseColor.rgb*=vec3(1.09,1.01,.92)*(1.+fibres-.37*bevel-.53*recess);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.28,.33,.34)+screw.y*18.,metal);
  float polish=.09+.42*metal+.05*wood;
`;
const paint = `
  // Painted non-slip sheets. Break up the sheen on the runner's line
  // with overlapping shoe scuffs and fine aggregate.
  float roller=grainField(p*vec2(5.1,.84));
  float rubber=grainField(p*vec2(9.,3.)+roller);
  float track=1.-smoothstep(.1,1.2,abs(abs(p.x)-.43));
  float marks=track*smoothstep(.53,.9,rubber)*(.3+.7*roller);
  float grit=(grainHash(floor(p*280.))-.5)*(1.-smoothstep(.002,.009,px));
  vec2 joint=abs(fract(p/vec2(1.4,2.)+.5)-.5)*vec2(1.4,2.);
  float edge=min(joint.x,joint.y);
  float groove=(1.-smoothstep(.005,.012+px,edge))*(.025/(.025+px));
  float lip=(1.-smoothstep(.003,.008+px,abs(edge-.019)))*(.012/(.012+px));
  // Grip strips every metre along the sloping fan, whatever the launch
  // angle. Leave the painted centre lettering and the flat deck clear.
  float ramp=${RAMP_LENGTH.toFixed(2)};
  float forwardRun=ramp*(1.-p.y/${deckRun.toFixed(5)});
  float run=length(vec2(p.x,forwardRun));
  float nearby=step(0.,forwardRun)*(1.-smoothstep(.04,.18,px));
  float tapeColumn=abs(fract((abs(p.x)-.84)/1.32+.5)-.5)*1.32;
  float strip=max(tapeColumn-.19,abs(fract(run+.5)-.5)-.045);
  float grip=nearby*(1.-smoothstep(-.5*px,.005+.5*px,strip))*step(.8,run)*step(run,ramp-.7);
  // The last contrast band belongs to the red lip, fixed to the
  // platform in all views, including the water reflection.
  float band=nearby*(1.-smoothstep(.038-.5*px,.046+.5*px,abs(run-ramp+.21)));
  diffuseColor.rgb*=1.+.075*(roller-.5)+.074*grit-.12*marks-.5*groove+.2*lip-.53*grip;
  diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.r*vec3(1.,.83,.56),.87*band);
  float polish=.094+.062*marks+.06*grit;
`;

function boardMaterial(source,wood) {
  const m=source.clone();
  m.customProgramCacheKey=()=>wood?'gangway-oak':'deck-paint';
  m.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec3 vDeck;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvDeck=position;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>'+common)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 p=vDeck.xz;
        float px=max(length(dFdx(p)),length(dFdy(p)));
        ${wood?timber:paint}`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        float wet=1.-smoothstep(.55,.82,roughness);
        float film=wet*smoothstep(.28,.72,grainField(p*vec2(2.7,1.3)));
        roughnessFactor=clamp(roughnessFactor-polish+.11*wet-.19*film,.26,.95);
        diffuseColor.rgb*=1.-.13*film;`);
  };
  return m;
}

export function finishPlatform(platform){
  const finishes=new Map();
  platform.traverse(part=>{
    if(!part.isMesh)return;
    const m=part.material;
    if(!finishes.has(m)){
      if(/^(Gangway plank|Deck \|)/.test(m.name)){
        finishes.set(m,boardMaterial(m,m.name.startsWith('Gangway')));
      }else if(part.userData.platformRole==='frame'){
        const steel=m.clone();
        steel.metalness=.62;
        steel.roughness=.39;
        finishes.set(m,steel);
      }else return;
    }
    part.material=finishes.get(m);
  });
}
