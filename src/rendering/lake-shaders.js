import { lakeModes } from '../domain/lake-waves.js';
import { windFieldGLSL } from './wind-field.js';

export const atmosphere = `
uniform float nightScene, rainScene, twilight;
uniform float clockTime;
uniform float meanWind;
uniform float gust;
uniform vec2 windRotation;
vec2 windDirection(vec2 d){float c=windRotation.x, s=windRotation.y;return vec2(c*d.x-s*d.y,s*d.x+c*d.y);}
uniform vec3 sunlight;
float hash(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noiseField(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
#ifdef FRAGMENT_SKY
uniform sampler2D cloudLight;
vec3 cloudLayer(vec3 ray) {
  // Rotate the baked lighting into the sun's azimuth. Drift the sampling
  // direction along the wind on the tangent plane of the cloud base.
  vec2 flow=windDirection(vec2(.906,.423));
  vec3 d=normalize(ray-vec3(flow.x,0.,flow.y)*ray.y*meanWind*clockTime*.00055);
  vec2 axis=normalize(sunlight.xz);
  float angle=atan(dot(d.xz,vec2(-axis.y,axis.x)),dot(d.xz,axis));
  vec2 uv=vec2(angle*.159154943,asin(clamp(d.y,0.,1.))*.636619772);
  // Avoid the discontinuity at the panorama seam when choosing a mip level.
  #ifdef WATER_EDGE
    vec3 layer=textureLod(cloudLight,uv,2.).rgb;
  #else
  vec2 dx=dFdx(uv), dy=dFdy(uv);
  dx.x-=floor(dx.x+.5);
  dy.x-=floor(dy.x+.5);
  vec3 layer=textureGrad(cloudLight,uv,dx,dy).rgb;
  #endif
  layer.gb=min(layer.gb,vec2(layer.r));
  return layer*smoothstep(.023,.105,d.y)*(1.-smoothstep(.95,1.,d.y));
}

vec3 skyColor(vec3 ray) {
  float h=max(ray.y,0.);
  float mu=clamp(dot(ray,sunlight),0.,1.);
  float forwardGlow=pow(mu,9.);
  vec3 clouds=cloudLayer(ray);
  float clear=1.-clouds.r;
  if(rainScene>.5){
    // A continuous lower deck under the existing cloud field. The warm
    // opening faces the sun but casts no pin-sharp solar disc.
    vec2 p=ray.xz/max(.16,h+.13)-windDirection(vec2(.906,.423))*clockTime*.012;
    float scud=.64*noiseField(p*1.35)+.36*noiseField(p*3.5);
    vec3 grey=mix(vec3(.14,.24,.36),vec3(.55,.72,.82),
      .6*scud+.4*clouds.g);
    vec3 mist=vec3(.52,.68,.78);
    return mix(grey,mist,exp(-9.*h))+vec3(.21,.19,.15)*forwardGlow;
  }
  if(nightScene>.5) {
    vec3 sky=mix(vec3(.094,.14,.35),vec3(.009,.019,.079),1.-exp(-9.*h));
    sky+=vec3(.056,.022,.008)*exp(-38.*h);
    vec3 cloud=vec3(.026,.044,.086)*clouds.r+vec3(.084,.127,.194)*clouds.g;
    vec3 moon=vec3(.55,.76,1.)*(.09*forwardGlow+.31*pow(mu,240.)+5.*smoothstep(.99993,.99997,mu));
    vec2 stars=ray.xz/(1.+h)*340.;
    float point=1.-smoothstep(.02,.22,length(fract(stars)-.5));
    float star=step(.993,hash(floor(stars)))*point*smoothstep(.09,.41,h);
    // Thin cloud still transmits a little of the moon's light.
    return (sky+star*.49)*clear+moon*(.24+.76*clear)+cloud;
  }
  if(abs(twilight)>.5){
    bool dusk=twilight>0.;
    float rim=4.*clear*clouds.r;
    float glow=pow(mu,5.);
    vec3 high=dusk ? vec3(.055,.122,.39) : vec3(.085,.435,.74);
    vec3 low=dusk ? mix(vec3(.86,.35,.39),vec3(1.65,.54,.14),glow) : vec3(1.12,.79,.68);
    vec3 mid=dusk ? vec3(.37,.24,.53) : vec3(.43,.77,.94);
    vec3 air=mix(mix(high,mid,exp(-3.8*h)),low,exp(-10.*h));
    vec3 shade=dusk?vec3(.29,.18,.34):vec3(.48,.63,.85);
    vec3 lit=dusk?vec3(1.48,.53,.20):vec3(1.1,.87,.71);
    vec3 vapour=shade*clouds.r+lit*(clouds.g*.91+rim*.23+clouds.b*.26);
    vec3 glare=lit*(.24*forwardGlow+1.25*pow(mu,165.)+4.*smoothstep(.99976,.99988,mu));
    return air*clear+vapour+glare*(.21+.79*clear);
  }
  vec3 zenith=vec3(.009,.263,.68);
  vec3 horizon=mix(vec3(.55,.93,1.19),vec3(1.16,.896,.615),forwardGlow);
  vec3 sky=mix(zenith,horizon,exp(-6.2*h));
  sky+=vec3(.035,.152,.26)*exp(-2.7*h);
  vec3 light=vec3(1.,.87,.64);
  // Diffuse skylight beneath the cloud, sunlit edges and multiple scattering.
  vec3 cloud=clouds.r*vec3(.51,.72,.96)+clouds.b*vec3(.31,.35,.39)
            +clouds.g*light*(1.48+1.13*forwardGlow);
  vec3 sun=light*(.138*forwardGlow+.92*pow(mu,84.)+3.2*pow(mu,1050.)
                +15.*smoothstep(.999964,.999994,mu));
  // Forward scattering brightens thin cloud edges. Use the same
  // angular falloff for the atmosphere over the far bank and its reflection.
  float rim=4.*clear*clouds.r;
  vec3 veil=vec3(1.,.72,.42)*(.34*pow(mu,6.)*exp(-5.4*h)+.22*forwardGlow*rim);
  return (sky+sun)*clear+cloud+veil;
}
#endif
`;

const glsl = value => value.toFixed(10);
const cutoff = .55;
const maxWaveCell = cutoff * 2*Math.PI / Math.min(...lakeModes.map(m => m.k));
const resolved = lakeModes.map(({k,omega,amplitude,x,z,phase}) =>
  `mode(p,windDirection(vec2(${glsl(x)},${glsl(z)})),${glsl(k)},${glsl(omega)},${glsl(amplitude)},${glsl(phase)},footprint)`).join('+');

export const waterField = `
${windFieldGLSL}
uniform vec2 windPlatform; // cos and sin of the platform’s world yaw
uniform float waveClock;
uniform float verticalWind;
const float maxWaveCell = ${glsl(maxWaveCell)};
vec2 platformPosition(vec2 world){
  return vec2(dot(world,vec2(windPlatform.x,-windPlatform.y)),
              dot(world,vec2(-windPlatform.y,-windPlatform.x)));
}
uniform sampler2D shallowMask;
uniform vec4 shoreBounds;
uniform float shoreReady;
uniform vec3 impact; // contact x, z and elapsed seconds
uniform vec2 impactDirection;
uniform float impactPower;
vec2 shoreUV(vec2 p){return vec2((p.x-shoreBounds.x)/(shoreBounds.z-shoreBounds.x),
                                  (shoreBounds.w-p.y)/(shoreBounds.w-shoreBounds.y));}
float shallowness(vec2 uv){
  if(shoreReady<.5 || any(lessThan(uv,vec2(0.))) || any(greaterThan(uv,vec2(1.)))) return 0.;
  return texture2D(shallowMask,uv).g;
}
// A finite directional spectrum. Height, d(height)/dx, d(height)/dz share wave phases.
// Frequencies follow the gravity–capillary deep-water dispersion relation in SI units.
vec3 mode(vec2 p, vec2 dir, float k, float omega, float amplitude, float phase, float footprint) {
  float angle=k*dot(p,dir)-omega*waveClock+phase;
  float weight=1.-smoothstep(.16,${glsl(cutoff)},footprint*k/6.2831853);
  return weight*amplitude*vec3(sin(angle),dir*(k*cos(angle)));
}
vec3 band(vec2 p,vec2 dir,float wavelength,float amplitude,float phase,float footprint){
  float k=6.2831853/wavelength;
  float omega=sqrt(9.80665*k+.000073*k*k*k);
  float angle=k*dot(p,dir)-omega*clockTime+phase;
  float filtered=1.-smoothstep(.16,.55,footprint/wavelength);
  // A second oblique mode spreads each band into short, intersecting crests.
  float spread=.36+.13*sin(phase+1.);
  vec2 oblique=vec2(dir.x*cos(spread)-dir.y*sin(spread),dir.x*sin(spread)+dir.y*cos(spread));
  float k2=k*1.17, omega2=sqrt(9.80665*k2+.000073*k2*k2*k2);
  float secondary=k2*dot(p,oblique)-omega2*clockTime+phase*2.34+1.2;
  return filtered*amplitude*(.63*vec3(sin(angle),dir*(k*cos(angle)))+
                             .37*vec3(sin(secondary),oblique*(k2*cos(secondary))));
}
vec3 waves(vec2 p,float shore,float footprint,out vec3 localFlow){
  vec3 landing=vec3(0.);
  float age=impact.z;
  if(age>0. && age<7.){
    vec2 delta=p-impact.xy;
    float r=length(delta), ring=r-1.35*age;
    float envelope=exp(-ring*ring/.62-age*.52);
    float pulse=.035*sin(ring*7.)*envelope;
    float slope=.035*envelope*(7.*cos(ring*7.)-2.*ring/.62*sin(ring*7.));
    landing=vec3(pulse,slope*delta/max(r,.02))*smoothstep(0.,.12,age)
           *(1.-smoothstep(5.,7.,age))*(1.-smoothstep(.12,.35,footprint));
  }
  vec2 point=platformPosition(p);
  float waveGroup=1.+.14*cos(dot(point,vec2(.10,.07))-.27*waveClock)
                   +.10*cos(dot(point,vec2(.04,-.12))+.31*waveClock);
  // Reuse the physical field lookup in the small-ripple shading pass.
  // XY is horizontal air travel in world XZ. Z is the wind field's
  // updraft at aircraft height. It never affects the water geometry.
  vec3 wind=windOffset>=0.?windAtPoint(point,verticalWind):vec3(0.);
  vec2 right=vec2(windPlatform.x,-windPlatform.y);
  vec2 aft=vec2(windPlatform.y,windPlatform.x);
  localFlow.z=wind.z;
  localFlow.xy=windOffset>=0.?wind.x*aft-wind.y*right:meanWind*windDirection(vec2(.906,.423));
  float speed=windOffset>=0.?length(wind.xy):meanWind;
  float windScale=.13+.64*speed+.28*gust;
  float offshore=1.-.72*shore;
  vec3 surface=${resolved};
  vec3 detail=band(p,windDirection(vec2(.852,.524)),.78,.009,1.,footprint)
          +band(p,windDirection(vec2(.558,.830)),.34,.004,3.,footprint)
          +band(p,windDirection(vec2(.996,-.091)),.151,.002,5.,footprint);
  surface.yz+=detail.yz*offshore;
  return surface*windScale*waveGroup+landing;
}
`;
