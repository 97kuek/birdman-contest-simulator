import * as T from 'three';

// The canopy belongs to the pilot's eye. Wing checks borrow the same
// camera, but not the glass. Use the wave clock for pause and replay seeks.
export function canopyFrame(weather, view, cutaway, time, sample, face, hit = null, cues = null) {
  if ((!weather.rain && !hit && !cues) || view !== 'pilot' || cutaway || !(time > 0) || !face) return null;
  const speed = sample?.speed ?? 0;
  const slip = sample?.sideslipDeg;
  const across = Number.isFinite(slip) ? speed * Math.sin(T.MathUtils.degToRad(slip))
    : sample?.crosswind ?? weather.field?.cross ?? 0;
  return {
    time, face, hit, rain:!!weather.rain, night:weather.period === 'night',
    rush: T.MathUtils.smoothstep(speed, 2, 13),
    side: T.MathUtils.clamp(-across / 4 + Math.sin(sample?.bank ?? 0), -1, 1),
  };
}

// Project the real display, including changes of zoom, pilot posture and
// aircraft. A soft margin hides the water behind the LCD and its bezel.
const projection = new T.Matrix4(), bounds = new T.Box3();
export function panelBounds(face, camera, out) {
  if (!face.geometry.boundingBox) face.geometry.computeBoundingBox();
  projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(face.matrixWorld);
  bounds.copy(face.geometry.boundingBox).applyMatrix4(projection);
  const {min,max} = bounds;
  return out.set((min.x+max.x)*.25+.5, (min.y+max.y)*.25+.5,
    (max.x-min.x)*.25, (max.y-min.y)*.25);
}

// A quad per bead, not a fullscreen noise filter. Beads stick until they
// collect enough water to slide, then leave a thin, tapering wet trail.
const vertexShader = `
  uniform vec2 size;
  uniform vec3 hit;
  uniform float rainCount;
  uniform vec4 panel;
  uniform float clock, rush, side, zoom;
  varying vec2 p, scale, tangent;
  varying float opacity, run, seed;

  vec3 hash(float n) {
    vec3 a = fract(n * vec3(.1031,.1030,.0973));
    a += dot(a, a.yxz + 33.33);
    return fract((a.xxy + a.yzz)*a.zyx);
  }

  void main() {
    float id = float(gl_InstanceID)+1.;
    vec3 h = hash(id);
    float cycle = clock / (3.3+6.7*h.x) + h.y;
    float age = fract(cycle);
    vec3 spot = hash(id+floor(cycle)*37.17);
    seed = h.z;
    float mass = pow(spot.z,3.6);
    float slide = smoothstep(.47+.25*h.y,.99,age)*mass;
    float growth = smoothstep(.0,.035,age);
    float speed = .48 + rush*1.48;
    vec2 direction = vec2((spot.x-.5)*rush*1.65+side*.45+.14*(seed-.5), -.65+.35*rush);
    tangent = normalize(direction);
    vec2 across = vec2(-tangent.y,tangent.x);
    vec2 centre = (spot.xy-.5)*1.10;
    centre += slide*speed*.14*direction;
    centre.x += .004*slide*sin(age*26.+seed*25.);
    centre = .5 + centre*zoom;
    run = slide*speed;
    float shortAxis = min(size.x,size.y);
    // In portrait the short side shrinks, but the glass is just as close.
    float portrait = smoothstep(1.,2.,size.y/size.x);
    float radius = (.0022+.013*mass)*shortAxis*zoom*(.78+.34*age)*growth*(1.+.35*portrait);
    bool spray=id>rainCount;
    if(spray) {
      float t=clamp((hit.x-.35*h.y)/(.45+.5*spot.y),0.,1.);
      float jet=sin(t*(1.63+.67*spot.x));
      float launch=sign(h.x-.5);
      float x=h.x+hit.z*.18+.061*(spot.z-.5);
      float energy=(.42+.65*hit.y)*(.54+.54*abs(x-.5)+.54*h.z);
      centre=vec2(x+.087*t*launch,.04+energy*jet+.13*h.y-.165*t*t);
      growth=smoothstep(.02,.19,t);
      radius=shortAxis*(.0018+.013*spot.x*spot.x)*growth;
      run=1.47*(1.-smoothstep(0.,.73,t));
      age=t*.79;
      tangent=normalize(vec2(.23*launch,1.-1.34*t));
      across=vec2(-tangent.y,tangent.x);
    }
    float stretch = 1.+.48*run;
    scale = vec2(radius/stretch,radius*stretch);
    p = vec2(position.x*1.22,position.y*1.22 - max(0.,-position.y)*run*1.9);
    vec2 offset = across*p.x*scale.x + tangent*p.y*scale.y;
    // Sparser around the flight line. Leave a few tiny beads there so
    // the clear area never reads as a cut-out in the middle of the glass.
    float edge = smoothstep(.08,.43,length((centre-vec2(.5,.57))*vec2(1.,1.55)));
    float visibility = spray ? .66+.21*seed : mix(.48,.96,edge);
    vec2 gap = (abs(centre-panel.xy)-panel.zw)*size;
    float clearance = max(gap.x,gap.y)-radius*stretch;
    opacity = visibility*growth*(1.-smoothstep(.87,1.,age))
      * smoothstep(.12,.39,centre.y)*smoothstep(.012,.07,clearance/shortAxis);
    gl_Position = vec4(2.*(centre+offset/size)-1.,0.,1.);
  }`;

const sampleView = `
  // The HDR lens already has a linear scene texture. On phones the copy
  // from the antialiased drawing buffer is already in display space.
  vec3 sampleView(vec2 uv) {
    vec3 c=texture2D(sceneColour,uv).rgb;
    if (!hdr) return c;
    c *= texture2D(exposure,vec2(.5)).r*mix(1.12,1.,night);
    return linearToOutputTexel(vec4(clamp(c*(1.68*c+mix(.33,.53,night))/(c*(1.62*c+.69)+.46),0.,1.),1.)).rgb;
  }
`;

// Two thin reflections on the acrylic. The LCD texture is the instrument
// in this aircraft. Its faint virtual image follows the pilot's eye, with
// a little curvature and defocus so it cannot read as a second display.
const glassVertex = `
  varying vec2 uvGlass;
  void main(){
    uvGlass = position.xy*.5+.5;
    gl_Position = vec4(position.xy,0.,1.);
  }`;

const glassFragment = `
  varying vec2 uvGlass;
  uniform sampler2D lcd;
  uniform vec4 panel;
  uniform vec3 sunlight;
  uniform float night;
  uniform vec3 hit;
  uniform vec2 size;
  uniform sampler2D sceneColour, exposure;
  uniform bool hdr;
  ${sampleView}
  float hash2(vec2 cell){
    vec3 a=fract(cell.xyx*vec3(.1031,.103,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  float ripple(vec2 x){
    vec2 c=floor(x), f=fract(x);
    f=f*f*(3.-2.*f);
    return mix(mix(hash2(c),hash2(c+vec2(1,0)),f.x),
      mix(hash2(c+vec2(0,1)),hash2(c+1.),f.x),f.y);
  }
  void main(){
    vec2 uv=uvGlass;
    vec2 edge=abs(uv-panel.xy)-panel.zw;
    float mask=smoothstep(.01,.047,max(edge.x,edge.y));
    if(mask<.001) discard;
    vec2 v=uv*2.-1.;
    float side=abs(v.x);
    float rim=v.y-.48*side*side-.08*sunlight.y;
    float sky=(.065*smoothstep(.49,1.,side)+.041*smoothstep(.51,1.,v.y));
    float band=(1.-smoothstep(.002,.065,abs(rim-.54)))+.38*(1.-smoothstep(.001,.023,abs(rim-.44)));
    float facing=clamp(.52+sunlight.x*v.x*.68,0.,1.);
    float a=(sky+band*.089*side*side)*facing*sunlight.z;
    vec3 c=vec3(.77,.91,1.)*a;
    vec2 q=(uv-panel.xy)/max(panel.zw,vec2(.001));
    q=vec2(q.x*.38+.12,q.y*1.03-1.6+q.x*q.x*.063);
    if(max(abs(q.x),abs(q.y))<.53){
      float fade=(1.-smoothstep(.26,.53,max(abs(q.x),abs(q.y))));
      vec3 ghost=texture2D(lcd,q+.5,3.7).rgb;
      float reflection=fade*mix(.039,.057,night)*max(ghost.r,ghost.g);
      a+=reflection;
      c+=vec3(.58,.87,1.)*reflection;
    }
    if(hit.x>=0.){
      // A ragged curling front, followed by draining rivulets and open
      // holes. The instrument is inside the canopy and stays uncovered.
      float t=hit.x;
      float wetSide=clamp(1.+hit.z*v.x,0.,1.6);
      float lift=smoothstep(.015,.5,t)*(1.-.47*smoothstep(.61,1.,t));
      vec2 st=uv*vec2(15.*size.x/size.y,9.);
      st.y-=lift*3.;
      float ridge=ripple(st);
      float film=ripple(st*2.71+ridge);
      float flecks=ripple(st*7.6+film);
      float limitY=lift*(.36+hit.y*.53)*(.39+.46*side+.27*ridge+.19*film+.07*flecks)*wetSide;
      float depth=limitY-uv.y;
      if(depth>-.025){
        float froth=1.-smoothstep(.002,.024,abs(depth));
        float fill=smoothstep(-.025,.02,depth)*smoothstep(.14,.52,film+ridge*.23-.32*t);
        vec2 flow=vec2(ridge-.5,film-.34)*.082+vec2(flecks-.5)*.018;
        vec3 behind=sampleView(uv+flow);
        vec3 foam=mix(vec3(.86,.98,1.),vec3(.39,.6,.78),night);
        vec3 water=mix(behind*vec3(.65,.88,.99),foam,.095+.41*froth+.18*film+.28*smoothstep(.53,.94,flecks));
        float wash=fill*(.82-.43*smoothstep(.65,1.,t));
        c=c*(1.-wash)+water*wash;
        a=mix(a,1.,wash);
      }
    }
    gl_FragColor=vec4(c/max(.001,a),a*mask);
  }`;

const fragmentShader = `
  uniform sampler2D sceneColour, exposure;
  uniform bool hdr;
  uniform float night;
  uniform vec2 size;
  uniform vec4 panel;
  varying vec2 p, scale, tangent;
  varying float opacity, run, seed;

  ${sampleView}
  void main() {
    vec2 uv=gl_FragCoord.xy/size;
    vec2 clearOfPanel=(abs(uv-panel.xy)-panel.zw)*size;
    if (opacity<.008 || max(clearOfPanel.x,clearOfPanel.y)<.012*min(size.x,size.y)) discard;
    vec2 q=p;
    q.x+=.044*sin(q.y*4.+seed*18.)+.067*q.y*q.y/(1.+q.y*q.y);
    q.x*=1.-.12*clamp(q.y,-1.,1.);
    float r=length(q);
    float aa=clamp(fwidth(r)*.75,.10,.38);
    float bead=1.-smoothstep(1.-aa,1.+aa,r);
    float tail=(1.-smoothstep(.01,.2+aa,abs(q.x)))*smoothstep(-1.15-run*1.9,-.8,q.y)
      *(1.-smoothstep(-.94,-.58,q.y))*smoothstep(.03,.68,run);
    if (bead+tail<.002) discard;
    vec2 across=vec2(-tangent.y,tangent.x);
    vec2 n=across*q.x+tangent*q.y;
    // Inverted miniature of the actual view under a convex water surface.
    vec2 centre=uv-(across*p.x*scale.x+tangent*p.y*scale.y)/size;
    vec2 focus=centre-n*mix(2.2,5.8,smoothstep(.0,1.,r))*scale.y/size;
    vec2 blur=vec2(1.+scale.x*.37)/size;
    vec3 refracted=(sampleView(focus+blur)+sampleView(focus-blur)
      +sampleView(focus+vec2(blur.x,-blur.y))+sampleView(focus+vec2(-blur.x,blur.y)))*.25;
    float rim=smoothstep(.53,.98,r);
    float glint=exp(-34.*dot(n-vec2(-.29,.53),n-vec2(-.29,.53)));
    float crescent=exp(-55.*pow(abs(r-.76),2.))*smoothstep(.25,.86,-n.y);
    vec3 colour=refracted*(.95-.34*rim)+vec3(.043,.062,.078);
    colour+=vec3(.82,.93,1.)*(.54*glint+.39*crescent+.13*rim);
    colour=mix(vec3(.78,.88,.94),colour,bead);
    gl_FragColor=vec4(colour,opacity*(bead*.88+.18*tail));
  }`;

export function createCanopyRain(renderer) {
  const uniforms = {
    size:{value:new T.Vector2()}, panel:{value:new T.Vector4()},
    clock:{value:0}, rush:{value:0}, side:{value:0}, zoom:{value:1},
    night:{value:0}, hit:{value:new T.Vector3()}, rainCount:{value:0},
    lcd:{value:null}, sunlight:{value:new T.Vector3()},
    hdr:{value:false}, sceneColour:{value:null}, exposure:{value:null},
  };
  const geometry = new T.InstancedBufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  // The tangent basis reverses winding in clip space.
  geometry.setIndex([0,2,1,0,3,2]);
  const drops = new T.Mesh(geometry,new T.ShaderMaterial({
    uniforms,vertexShader,fragmentShader,transparent:true,depthTest:false,depthWrite:false,
  }));
  drops.frustumCulled=false;
  const glass = new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms,vertexShader:glassVertex,fragmentShader:glassFragment,
    transparent:true,depthTest:false,depthWrite:false,
  }));
  glass.frustumCulled=false;
  glass.renderOrder=-1;
  drops.add(glass);
  const lens = new T.OrthographicCamera(-1,1,1,-1,0,1);
  let copy;
  return (frame,camera,size,sceneColour,exposure)=>{
    const capture = !sceneColour && (frame?.rain || frame?.hit);
    if (copy && (!capture || copy.image.width!==size.x || copy.image.height!==size.y)) {
      copy.dispose();
      copy=null;
    }
    if (!frame || !size.x || !size.y) return;
    if (capture) {
      if (!copy) {
        copy=new T.FramebufferTexture(size.x,size.y);
        copy.minFilter=copy.magFilter=T.LinearFilter;
      }
      renderer.copyFramebufferToTexture(copy);
    }
    uniforms.hdr.value=!!sceneColour;
    uniforms.sceneColour.value=sceneColour ?? copy ?? null;
    const {hit,night} = frame;
    uniforms.night.value=+night;
    uniforms.hit.value.set(hit?.progress ?? -1,hit?.spray ?? 0,hit?.offset ?? 0);
    uniforms.lcd.value=frame.face.material?.map ?? null;
    glass.visible=!!uniforms.lcd.value;
    const light=uniforms.sunlight.value.set(-.87,.395,-.214).transformDirection(camera.matrixWorldInverse);
    light.z=night ? .22 : frame.rain ? .42 : 1;
    uniforms.exposure.value=exposure ?? null;
    uniforms.size.value.copy(size);
    uniforms.clock.value=frame.time;
    uniforms.rush.value=frame.rush;
    uniforms.side.value=frame.side;
    uniforms.zoom.value=T.MathUtils.clamp(Math.tan(T.MathUtils.degToRad(38))/
      Math.tan(T.MathUtils.degToRad(camera.fov*.5)),.95,1.9);
    panelBounds(frame.face,camera,uniforms.panel.value);
    const count=frame.rain ? Math.min(820,Math.round(255*Math.max(size.x/size.y,size.y/size.x))) : 0;
    uniforms.rainCount.value=count;
    geometry.instanceCount=count+(hit ? 420 : 0);
    const clear=renderer.autoClear;
    renderer.autoClear=false;
    try { renderer.render(drops,lens); }
    finally { renderer.autoClear=clear; }
  };
}
