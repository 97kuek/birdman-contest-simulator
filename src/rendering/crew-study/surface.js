import * as T from 'three';

// One material per rig, even on a joint containing several different surfaces.
// The local coordinates stay attached to each limb as the carrier runs.
export const moisture={value:0};
export const surface={shell:0,knit:1,skin:2,hair:3,eye:4};

function shade(shader,kind) {
  shader.uniforms.kitWet=moisture;
  shader.vertexShader=shader.vertexShader
    .replace('#include <common>', `#include <common>
      ${kind==null?'attribute vec3 finishData;':''}
      varying vec3 vFinish;
      varying vec3 vPiece;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vPiece=position;
      vFinish=${kind==null?'finishData':'vec3(0.,0.,'+kind+'.0)'};`);
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 vFinish;
      varying vec3 vPiece;
      uniform float kitWet;
      // Fade fibres out before they alias in the tracking camera.
      float thread(float phase) {
        return sin(phase)*(1.-smoothstep(1.1,3.1,fwidth(phase)));
      }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      float finishId=vFinish.z;
      bool knit=abs(finishId-1.)<.5;
      bool skin=abs(finishId-2.)<.5;
      bool hair=abs(finishId-3.)<.5;
      float fibre=0.;
      if(knit){
        if(finishId>1.12){
          vec2 p=vFinish.xy;
          float a=abs(p.x);
          float w=clamp(fwidth(p.y)+.4*fwidth(p.x),.001,.025);
          float hem=p.y+.31*p.x;
          float stripe=1.-smoothstep(.009-w,.009+w,abs(hem-.137));
          float yoke=min(p.y-.366+.36*a,.283-a);
          vec3 milk=vec3(.99,.985,.92);
          vec3 tape=mix(diffuseColor.rgb,milk,.42);
          diffuseColor.rgb=mix(diffuseColor.rgb,tape,stripe*.68);
          diffuseColor.rgb=mix(diffuseColor.rgb,tape,1.-smoothstep(.005-w,.005+w,abs(yoke+.018)));
          diffuseColor.rgb=mix(diffuseColor.rgb,milk,smoothstep(-w,w,yoke));
          // The shirt tucks behind the waistband as the pelvis bends.
          diffuseColor.rgb=mix(vec3(.007,.026,.068),diffuseColor.rgb,smoothstep(.046-w,.046+w,p.y));
          float collar=p.y-.436-.64*a;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.015,.041,.106),smoothstep(-w,w,collar));
          // Three swept feathers under the sun, printed on the left chest.
          vec2 q=p-vec2(-.076,.398);
          float wing=0.;
          for(int i=0;i<3;i++){
            float j=float(i);
            float dist=max(abs(q.x)-.031+j*.005,abs(q.y+.01*j+.31*q.x)-.0033);
            wing=max(wing,1.-smoothstep(-w,w,dist));
          }
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.006,.116,.214),wing);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.47,.01),1.-smoothstep(.009-w,.009+w,length(q-vec2(.012,.013))));
        }
        float warp=(vPiece.x+.73*vPiece.z)*1780.;
        float weft=vPiece.y*2090.;
        fibre=thread(warp+1.2*sin(weft))*.033+thread(weft*.5)*.021;
        diffuseColor.rgb*=(1.+fibre)*(1.-.20*kitWet);
      }else if(hair){
        float sweep=vFinish.x+sin(vFinish.y*4.+vFinish.x*2.)*.055;
        fibre=thread(sweep*36.)*.105+thread(sweep*107.+sin(sweep*27.))*.12
             +thread(sweep*208.)*.095;
        diffuseColor.rgb*=1.+.67*fibre;
      }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor=knit?.87:skin?.81:hair?.83+fibre*.10:finishId>3.5?.48:.56;
      roughnessFactor-=kitWet*(hair?.14:knit?.18:skin?.08:0.);`)
    .replace('#include <opaque_fragment>', `
      vec3 look=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
      float edge=1.-saturate(dot(look,normal));
      vec3 clothLight=reflectedLight.directDiffuse+reflectedLight.indirectDiffuse;
      if(skin){
        // Warm bounce in shade, soft falloff at the silhouette.
        vec3 wrap=diffuseColor.rgb*vec3(.23,.126,.09);
        outgoingLight-=.42*(reflectedLight.directSpecular+reflectedLight.indirectSpecular);
        outgoingLight+=wrap*(.27+edge*edge);
        #if NUM_DIR_LIGHTS > 0
          float facing=dot(normal,directionalLights[0].direction);
          outgoingLight+=wrap*(1.-smoothstep(0.,.74,abs(facing+.06)))*min(1.,directionalLights[0].color.r);
        #endif
      }else if(hair){
        // Broad broken highlight across the combed locks.
        float tilt=dot(normal,normalize(vec3(viewMatrix[1])));
        float stripe=tilt-.49+.095*thread(vFinish.x*12.+vFinish.y*3.)+.06*fibre;
        float sheen=exp(-stripe*stripe*18.)*(.76+fibre);
        outgoingLight-=.64*(reflectedLight.directSpecular+reflectedLight.indirectSpecular);
        outgoingLight+=clothLight*sheen*.38+(.005*sheen+.014*edge*edge)*vec3(.94,.91,1.);
      }else if(knit){
        outgoingLight+=edge*edge*(.20*clothLight+vec3(.021,.035,.044));
      }
      if(skin||knit||hair){
        // Approximate low-frequency bounce in the occluded underside of
        // the wing. The wrap follows the outdoor light and fades at night.
        float down=saturate(-dot(normal,viewMatrix[1].xyz));
        float daylight=smoothstep(.13,1.2,length(clothLight));
        // Preserve jersey colour in open shade, including inside the hangar.
        outgoingLight=mix(outgoingLight,diffuseColor.rgb*(.78+.27*edge),.26*daylight);
        outgoingLight+=diffuseColor.rgb*down*vec3(.19,.21,.18)*(.21+.79*daylight);
      }
      #include <opaque_fragment>`);
}

export function crewMaterial(kind) {
  const material=new T.MeshStandardMaterial({vertexColors:kind==null});
  material.customProgramCacheKey=()=>'crew-surface-'+(kind??'mixed');
  material.onBeforeCompile=shader=>shade(shader,kind);
  return material;
}
export const crewFinish=crewMaterial();
