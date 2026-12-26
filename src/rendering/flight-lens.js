import * as THREE from 'three';
import { createCanopyRain } from './canopy-rain.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Flight instruments are in the 3D scene. Leave the first metre in focus,
// including when the replay camera is looking through the fairing.
const vertexShader = `
  varying vec2 screen;
  void main() {
    screen = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }`;

const lighting = `
  varying vec2 screen;
  uniform sampler2D radiance;
  uniform sampler2D depthMap;
  uniform vec2 pixel;
  uniform float logFar, night;
  float metres(vec2 uv) {
    return exp2(texture2D(depthMap, uv).x * logFar) - 1.;
  }
  float luma(vec3 rgb) { return dot(rgb, vec3(.2126,.7152,.0722)); }
`;

// Use the open part of the frame. Bright sky, water sparkles and close
// instruments contribute very little to the adaptation of the pilot's eye.
const meter = lighting + `
  uniform sampler2D previous;
  uniform float response;
  void main() {
    float sum = 0., total = 0.;
    for (int i = 0; i < 12; i++) for (int j = 0; j < 8; j++) {
      vec2 p = vec2(.11,.19) + vec2(float(i)*.071, float(j)*.079);
      float d = metres(p);
      float w = .07 + smoothstep(.8, 2., d) * (1.-smoothstep(150., 850., d));
      sum += w * log2(.024 + min(1., luma(texture2D(radiance,p).rgb)));
      total += w;
    }
    float target = clamp(exp2(-.24*(sum/total+2.15)), .83, 1.14);
    target = mix(target, 1.06, night);
    float old = texture2D(previous, vec2(.5)).r;
    gl_FragColor = vec4(mix(old,target,response),0.,0.,1.);
  }`;

// Quarter-size separable glare. Roll off the sun and point lights before
// filtering so single bright pixels can't flash across an entire wing.
const diffuse = lighting + `
  uniform vec2 axis;
  uniform bool extract;
  vec3 tap(vec2 p) {
    vec3 c = texture2D(radiance,p).rgb;
    if (!extract) return c;
    float y = luma(c);
    return min(c,vec3(4.)) * smoothstep(mix(.62,.25,night),1.48,y);
  }
  void main(){
    vec3 c = tap(screen)*.2;
    for(int i=1; i<=4; i++){
      vec2 offset = axis*float(i);
      c += (tap(screen+offset)+tap(screen-offset))*(.20-.04*float(i));
    }
    gl_FragColor = vec4(c,1.);
  }`;

const finish = lighting + `
  uniform sampler2D glare, exposure;
  uniform float travel, focalLength;
  #ifdef FILTER_EDGES
  // Preserve the fine wires on high-DPI screens without a full-size MSAA
  // attachment. Blend along edges and leave flat areas alone.
  vec3 resolveEdge(vec3 center) {
    vec2 dx=vec2(pixel.x,0.), dy=vec2(0.,pixel.y);
    vec3 left=texture2D(radiance,screen-dx).rgb, right=texture2D(radiance,screen+dx).rgb;
    vec3 top=texture2D(radiance,screen+dy).rgb, bottom=texture2D(radiance,screen-dy).rgb;
    vec2 gradient=vec2(luma(right-left),luma(top-bottom));
    float weight=smoothstep(.045,.26,length(gradient));
    vec3 pair=abs(gradient.x)>abs(gradient.y) ? top+bottom : left+right;
    return mix(center,.5*pair,.28*weight);
  }
  #endif
  // Paired samples along the same line cancel the gradient of flat
  // surfaces. Reject the background across silhouettes and thin wires.
  float contact(vec2 uv, float d) {
    if (d > 65.) return 1.;
    float radius = clamp(.12*focalLength/d, 2., 12.);
    float span = radius*d/focalLength;
    float shade = 0.;
    vec2 stepUV = vec2(radius,0.);
    for(int i=0; i<4; i++) {
      vec2 delta=stepUV*pixel;
      float a = d-metres(uv+delta), b = d-metres(uv-delta);
      float valid = 1.-smoothstep(1.4,3.7,max(abs(a),abs(b))/span);
      shade += valid*smoothstep(.09,1.1,(a+b)/span);
      stepUV = mat2(.7071,.7071,-.7071,.7071)*stepUV;
    }
    return 1.-.096*shade*(1.-smoothstep(30.,65.,d));
  }
  vec3 film(vec3 c){
    // Smooth toe and shoulder, with a softer toe for moonlight.
    c *= mix(1.12,1.,night);
    vec3 y = (c*(1.68*c+mix(.33,.53,night)))/(c*(1.62*c+.69)+.46);
    return clamp(y,0.,1.);
  }
  void main(){
    vec3 c = texture2D(radiance,screen).rgb;
    #ifdef FILTER_EDGES
      c=resolveEdge(c);
    #endif
    float d = max(.01,metres(screen));
    vec2 lens = screen-.5;
    float r2 = dot(lens,lens);
    // Integrate forward travel during the shutter interval. Don't smear
    // the far skyline, the panel or a paused/reduced-motion frame.
    if (travel>0. && d>1.2 && d<90.) {
      vec2 drift=lens*min(travel/d,.021)*smoothstep(1.2,3.,d)*smoothstep(.01,.26,r2);
      c += texture2D(radiance,screen+drift*.25).rgb + texture2D(radiance,screen-drift*.25).rgb;
      c += texture2D(radiance,screen+drift*.5).rgb + texture2D(radiance,screen-drift*.5).rgb;
      c *= .2;
    }
    c *= contact(screen,d);
    vec3 halo=texture2D(glare,screen).rgb;
    c = c*.984 + halo*mix(.083,.185,night);
    c *= texture2D(exposure,vec2(.5)).r * (1.-.09*r2-.06*r2*r2);
    vec3 mapped=film(c);
    // Keep distant terrain quiet behind the glider and the runners.
    float farBank=smoothstep(35.,310.,d)*(1.-smoothstep(12000.,31000.,d));
    mapped=mix(vec3(luma(mapped)),mapped,1.15-.14*farBank);
    mapped=mix(mapped,vec3(.46,.72,.86),.093*farBank*(1.-night));
    gl_FragColor=vec4(max(mapped,vec3(0.)),1.);
    #include <colorspace_fragment>
    float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
    gl_FragColor.rgb+=(grain-.5)/255.;
  }`;

export function lensProfile(width, height, phone, hdr, samples) {
  // Bound multisample storage on high-DPI displays. Phones keep the
  // native antialiased framebuffer and don't allocate extra colour buffers.
  if (phone || !hdr || !width || !height) return null;
  const pixels = width * height;
  const scale = Math.min(1, Math.sqrt(4_000_000 / pixels));
  return {
    x: Math.max(1, Math.floor(width * scale)),
    y: Math.max(1, Math.floor(height * scale)),
    samples: pixels > 2_300_000 ? 0 : Math.min(4, samples),
  };
}

export function createFlightLens(renderer, phone) {
  const gl = renderer.getContext();
  const hdr = renderer.extensions.has('EXT_color_buffer_float');
  const supported = format => gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
  const samples = !phone && hdr ? supported(gl.RGBA16F).find(n =>
    n <= 4 && supported(gl.DEPTH_COMPONENT24).includes(n)) ?? 0 : 0;
  const size = new THREE.Vector2();
  let pipeline, rain;
  return (scene, camera, time, night, travel, canopy) => {
    if (canopy) rain ??= createCanopyRain(renderer);
    renderer.getDrawingBufferSize(size);
    const profile = lensProfile(size.x, size.y, phone, hdr, samples);
    if (!profile) {
      pipeline?.dispose();
      pipeline = null;
      renderer.render(scene,camera);
      rain?.(canopy,camera,size);
      return;
    }
    if (pipeline?.samples !== profile.samples) {
      pipeline?.dispose();
      pipeline = createPasses(renderer, profile.samples);
    }
    pipeline.draw(scene, camera, profile, time, night, travel);
    rain?.(canopy,camera,size,pipeline.colour,pipeline.exposure);
  };
}

function createPasses(renderer, samples) {
  const buffer = { type: THREE.HalfFloatType, depthBuffer: false };
  const sceneTarget = new THREE.WebGLRenderTarget(1,1,{
    type: buffer.type, depthTexture: new THREE.DepthTexture(1,1), samples,
  });
  const horizontal = new THREE.WebGLRenderTarget(1,1,buffer), glow = horizontal.clone();
  let history = horizontal.clone(), next = horizontal.clone();
  const uniforms = {
    pixel: { value: new THREE.Vector2() }, logFar: { value: 0 }, night: { value: 0 },
    glare: { value: glow.texture }, depthMap: { value: sceneTarget.depthTexture },
    travel: { value: 0 }, focalLength: { value: 0 }, exposure: { value: null },
    response: { value: 1 }, previous: { value: null }, radiance: { value: null },
    axis: { value: new THREE.Vector2() }, extract: { value: false },
  };
  const pass = fragmentShader => new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false,
  }));
  const measure = pass(meter), spread = pass(diffuse), output = pass(finish);
  if (!samples) output.material.defines.FILTER_EDGES = 1;
  let lastTime = -Infinity, lastScene;
  return {
    samples,
    colour:sceneTarget.texture,
    get exposure() {return history.texture;},
    draw(scene, camera, { x, y }, time, night, travel) {
      sceneTarget.setSize(x, y);
      horizontal.setSize(Math.ceil(x/4),Math.ceil(y/4));
      glow.setSize(horizontal.width,horizontal.height);
      renderer.setRenderTarget(sceneTarget);
      renderer.render(scene,camera);

      const elapsed = time-lastTime;
      uniforms.response.value = lastScene !== scene || elapsed <= 0 || elapsed > 500 || uniforms.night.value !== +night
        ? 1 : 1-Math.exp(-elapsed/420);
      lastTime = time;
      lastScene = scene;
      uniforms.pixel.value.set(1/x,1/y);
      uniforms.logFar.value = Math.log2(1+camera.far);
      uniforms.focalLength.value = y*.5*camera.projectionMatrix.elements[5];
      uniforms.travel.value = travel;
      uniforms.night.value = +night;
      uniforms.radiance.value = sceneTarget.texture;
      uniforms.previous.value = history.texture;
      renderer.setRenderTarget(next);
      measure.render(renderer);
      uniforms.exposure.value = next.texture;
      [history,next] = [next,history];

      uniforms.axis.value.set(1/horizontal.width,0);
      uniforms.extract.value = true;
      renderer.setRenderTarget(horizontal);
      spread.render(renderer);
      uniforms.axis.value.set(0,1/glow.height);
      uniforms.extract.value = false;
      uniforms.radiance.value = horizontal.texture;
      renderer.setRenderTarget(glow);
      spread.render(renderer);

      uniforms.radiance.value = sceneTarget.texture;
      renderer.setRenderTarget(null);
      output.render(renderer);
    },
    dispose() {
      for (const target of [sceneTarget, horizontal, glow, history, next]) target.dispose();
      for (const quad of [measure, spread, output]) quad.material.dispose();
    },
  };
}
