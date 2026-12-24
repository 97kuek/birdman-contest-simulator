import { DoubleSide, Group, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { courses, courseById } from '../domain/courses.js';

// A cross-section of swirling air. The transparent opening is centred on the
// same vertical plane used by the solver. No billboard turn towards the boat.
const vertexShader = `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec2 p;
  void main() {
    p = (uv - .5) * 2.7;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    #include <logdepthbuf_vertex>
  }`;
const fragmentShader = `
  #include <logdepthbuf_pars_fragment>
  varying vec2 p;
  uniform float clock, focus, cleared, goal, waterline;
  float stroke(float d, float width, float aa) {
    return 1. - smoothstep(width, width+aa, abs(d));
  }
  void main() {
    #include <logdepthbuf_fragment>
    float r=length(p), aa=max(.0007,fwidth(r));
    if (r < .66) {
      // The same half-radius as the centre bonus. Use broken ivory arcs
      // so that the approaching horizon stays clear of a solid reticle.
      if (focus < .5 || abs(r-.5) > .035) discard;
      float dash = smoothstep(.35,.65,cos(atan(p.y,p.x)*12.));
      float ink = stroke(r-.5,.005,aa);
      gl_FragColor=vec4(1.,.93,.69,dash*ink*.74*(1.-cleared));
      return;
    }
    if (r>1.34) discard;
    float a=atan(p.y,p.x);
    float phase=a-clock*.46;
    float curl=sin(phase*3.+.7*sin(a*2.+clock*.31));
    float eddy=sin(a*5.-clock*1.6);
    float d=r-1.-.012*eddy;
    float width=.013+.011*curl;
    float wisp=stroke(d+.041*curl,width,aa);
    float ribbon=stroke(d-.018*curl,.014-.009*curl,aa);
    float filament=stroke(d+.069*curl+.008*eddy,.003,aa)*(.55+.45*eddy);
    float seam=stroke(d-.018*curl-.017,.008,aa);
    vec3 ivory=vec3(1.5,1.38,.94);
    vec3 flax=mix(vec3(1.1,.61,.13),vec3(1.65,.99,.29),goal);
    vec3 shadow=vec3(.024,.19,.155);
    float veil=exp(-abs(d)*16.)*(.22+.11*curl);
    float edge=stroke(d-.018*curl+.012,.026-.008*curl,aa);
    vec3 color=mix(shadow,flax,seam);
    color=mix(color,ivory,max(wisp*.86,max(filament,ribbon)));
    float alpha=max(veil,max(edge*.78,max(seam,max(ribbon,max(wisp*.91,filament)))));
    // Each leaf has its own roll, rib and curved tip. Only the next ring
    // carries leaves so receding targets stay legible against the water.
    if (focus>.5) {
      for(int i=0;i<2;i++){
        float layer=float(i);
        float n=9.+layer*5.;
        float phi=(a-.49*clock-layer*.24*clock)*n/6.283185;
        float id=mod(floor(phi+.5),n);
        float seed=id*37.748+layer*5.;
        float drift=sin(seed+clock*1.21);
        float x=(fract(phi+.5)-.5)*6.283185/n;
        float y=d-.083*drift-layer*.078-.024*sin(clock*2.+seed);
        float tilt=.48*sin(seed*3.+clock*.7);
        vec2 q=mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*vec2(x,y);
        float size=(.084+.028*sin(seed*4.))*(1.-.38*layer);
        float u=q.x/size;
        float v=q.y+.014*(u*u-.35)*drift;
        float w=size*(.28+.14*sin(seed*2.+clock))*(1.-u*u);
        float leaf=1.-smoothstep(-aa*.3,aa*.85,abs(v)-w);
        vec3 pigment=mix(vec3(.33,.55,.08),flax,.57+.43*sin(seed+layer));
        pigment*=.65+.55*smoothstep(-.003,.003,v);
        pigment=mix(pigment,ivory,stroke(v,.001,aa)*.56);
        color=mix(color,pigment,leaf);
        alpha=max(alpha,leaf);
      }
    }
    // Let the air disperse before intersecting the wave crests on low gates.
    alpha *= smoothstep(waterline,waterline+.19,p.y);
    gl_FragColor=vec4(color,alpha*mix(.46,1.,focus)*(1.-cleared));
    #include <colorspace_fragment>
  }`;

export function createFlightRings() {
  const group = new Group();
  group.visible = false;
  const geometry = new PlaneGeometry(2.7, 2.7);
  const pool = Array.from({ length: Math.max(...courses.map(c => c.gates.length)) }, () => {
    const uniforms = { clock: { value: 0 }, focus: { value: 0 }, cleared: { value: 0 }, goal: { value: 0 }, waterline: { value: 0 } };
    const material = new ShaderMaterial({ uniforms, vertexShader, fragmentShader,
      transparent: true, side: DoubleSide, depthWrite: false, toneMapped: false });
    material.forceSinglePass = true;
    return { mesh: new Mesh(geometry, material), uniforms, passedAt: null };
  });
  let course;
  function update(leg, time, reduced, id = 1) {
    group.visible = leg != null;
    if (course?.id !== id) {
      course = courseById(id);
      group.clear();
      course.gates.forEach(({ right, height, forward }, i) => {
        const gate = pool[i];
        gate.passedAt = null;
        gate.mesh.position.set(right, height, -forward);
        gate.mesh.layers.mask = group.layers.mask;
        gate.uniforms.goal.value = +(i === course.gates.length - 1);
        group.add(gate.mesh);
      });
    }
    course.gates.forEach(({ radius }, i) => {
      const gate = pool[i];
      const { mesh, uniforms } = gate;
      const passed = group.visible && i < leg;
      gate.passedAt = passed ? gate.passedAt ?? time : null;
      const fade = passed ? reduced ? 1 : Math.min(1, (time - gate.passedAt) / .75) : 0;
      mesh.visible = fade < 1 && i <= leg + 2;
      mesh.scale.setScalar(radius * (1 + fade * .32));
      uniforms.waterline.value = -mesh.position.y / mesh.scale.y;
      uniforms.cleared.value = fade;
      uniforms.focus.value = i === leg || passed ? 1 : 0;
      uniforms.clock.value = reduced ? i : time + i;
    });
  }
  return { group, update };
}
