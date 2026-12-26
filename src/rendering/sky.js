import * as THREE from 'three';
import { atmosphere } from './lake-shaders.js';
import { sceneAssetUrl } from './asset-url.js';

let cloudMap;
function cloudLighting() {
  if (!cloudMap && typeof document !== 'undefined') {
    cloudMap = new THREE.TextureLoader().load(sceneAssetUrl('terrain/cloud-light.webp'));
    cloudMap.wrapS = THREE.RepeatWrapping;
  }
  return cloudMap ?? null;
}

export function createSkyDome(sunlight, haze = 0, meanWind = 1) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: {
      twilight: { value: 0 }, rainScene: { value: 0 }, compressSky: { value: 0 }, cloudLight: { value: cloudLighting() }, sunlight: { value: sunlight }, haze: { value: haze }, nightScene: { value: 0 },
      clockTime: { value: 0 }, meanWind: { value: meanWind }, windRotation: { value: new THREE.Vector2(1, 0) }, gust: { value: 0 },
    },
    vertexShader: `varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `varying vec3 ray;
      uniform float haze, compressSky;
      #define FRAGMENT_SKY
      ${atmosphere}
      void main() {
        vec3 direction = normalize(ray);
        vec3 color = skyColor(direction);
        if (haze > 0. && nightScene < .5) {
          // A thin, pale cloud layer over the foothills, still blue overhead.
          float height = max(direction.y, 0.);
          vec2 p = direction.xz / max(.12, height + .08);
          float cloud = .60 * noiseField(p) + .40 * noiseField(p * 3.4);
          float veil = .46 * haze * (1. - .45 * height) * (.60 + .40 * cloud);
          color = mix(color, vec3(.78, .82, .83), veil);
        }
        float clearDay=(1.-nightScene)*(1.-rainScene)*(1.-abs(twilight));
        color=mix(color,color*vec3(.88,1.08,1.17)+vec3(.014,.064,.064),.7*clearDay);
        // Compress bright cumulus on the native framebuffer and on the
        // low-precision reflection target. The HDR pass has its own shoulder.
        if (compressSky > .5) {
          vec3 excess = max(vec3(0.), color-.56);
          color = min(color,vec3(.56)) + excess/(1.+2.32*excess);
        }
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(48000, 48, 24), material);
  dome.onBeforeRender = renderer => {
    material.uniforms.compressSky.value = renderer.getRenderTarget()?.texture.type === THREE.HalfFloatType ? 0 : 1;
  };
  dome.renderOrder = -10;
  return dome;
}

// A small linear-radiance probe for the canopy, wing film and metal tubing.
// Three prefilters it once per GL context for the different surface roughnesses.
// Keep the sun in the directional light to avoid a second, unshadowed highlight.
export function addSkyReflection(scene, ground) {
  const width = 128, height = 64;
  const data = new Uint8Array(width * height * 4);
  const horizon = new THREE.Color(0xe6f3ff), zenith = new THREE.Color(0x458dd7);
  const floor = new THREE.Color(ground), color = new THREE.Color();
  for (let y = 0; y < height; y++) {
    const up = Math.sin(Math.PI*((y+.5)/height-.5));
    color.copy(horizon).lerp(up > 0 ? zenith : floor, 1-Math.exp(-Math.abs(up)*(up > 0 ? 4 : 12)));
    for (let x = 0; x < width; x++) {
      const i = (y*width+x)*4;
      data[i] = Math.round(255*color.r);
      data[i+1] = Math.round(255*color.g);
      data[i+2] = Math.round(255*color.b);
      data[i+3] = 255;
    }
  }
  const probe = new THREE.DataTexture(data,width,height);
  probe.mapping = THREE.EquirectangularReflectionMapping;
  probe.magFilter = probe.minFilter = THREE.LinearFilter;
  probe.needsUpdate = true;
  scene.environment = probe;
}
