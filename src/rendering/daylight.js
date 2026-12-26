import * as THREE from 'three';
import { terrainLighting } from './terrain/assets.js';
import { sunDirection } from './lake.js';

// A readable moonlit training scene. Lamp positions and moon bearing are artistic settings.
export function createDaylight({ scene, skyLight, directLight, platform, lake }) {
  const moonDirection = new THREE.Vector3(-.96, .116, -.16).normalize();
  const eveningSun = new THREE.Vector3(-.97,.124,-.25).normalize();
  const morningSun = new THREE.Vector3(.85,.18,.32).normalize();
  let lightTerrain;
  const windows = new Set();
  const exposed = new Map();
  const lamps = [], lenses = new Map();
  platform.traverse(part => {
    if(part.isMesh && /^(Deck \||Gangway plank)/.test(part.material.name)){
      const m=part.material;
      exposed.set(m,{color:m.color.clone(),roughness:m.roughness});
    }
    if (part.isPointLight) lamps.push(part);
    if (part.userData.platformRole === 'lampLens') {
      part.material = part.material.clone();
      lenses.set(part.material, part.material.emissiveIntensity);
    }
  });

  let current;
  scene.add(directLight.target);
  return function setNight(night, landscape, focus, rain=false, period='day') {
    const twilight=period==='sunset'?1:period==='dawn'?-1:0;
    const direction=night?moonDirection:twilight>0?eveningSun:twilight<0?morningSun:sunDirection;
    // Track the wings beyond the launch deck, keeping the sun angle constant.
    directLight.target.position.copy(focus);
    directLight.position.copy(focus).addScaledVector(direction, 60);
    if (landscape && !lightTerrain) {
      lightTerrain = terrainLighting(landscape, '#617a99');
      landscape.traverse(({ material }) => {
        if (material && /Hikone · (Glazing|Milk glass|Shoji paper)$/.test(material.name)) windows.add(material);
      });
      current = undefined;
    }
    const condition=rain?'rain':night?'night':period;
    if (current === condition) return;
    current = condition;
    for(const [m,dry] of exposed){
      m.color.copy(dry.color).multiplyScalar(rain?.68:1);
      m.roughness=rain?.52:dry.roughness;
    }
    lake.setNight(night, direction, rain, twilight);
    directLight.color.setHex(night ? 0xb9d8ff : 0xffedcd);
    directLight.intensity = rain ? .53 : night ? .84 : 3.65;
    skyLight.color.setHex(night ? 0xb6d2ff : 0xd0e6ff);
    skyLight.groundColor.setHex(night ? 0x687c91 : 0x8ab6c0);
    scene.environmentIntensity = night ? .063 : .43;
    skyLight.intensity = scene.environment ? (night ? .52 : 1.06) : (night ? .61 : 1.62);
    scene.background.setHex(night ? 0x516b83 : 0xb7d6de);
    scene.fog.color.setHex(night ? 0x2e4461 : 0x9cbfdc);
    scene.fog.density = night ? .000065 : .00008;
    if(twilight){
      const dusk=twilight>0;
      directLight.color.setHex(dusk?0xffaf66:0xffdfa7);
      directLight.intensity=dusk?3.25:2.81;
      skyLight.color.setHex(dusk?0xf3cced:0xd3eaff);
      skyLight.groundColor.setHex(dusk?0x9287b9:0x85b0bd);
      skyLight.intensity=dusk?1.19:1.51;
      scene.environmentIntensity=dusk?.23:.36;
      scene.background.setHex(dusk?0xffac85:0xffded8);
      scene.fog.color.setHex(dusk?0xe99b88:0xc4deea);
      scene.fog.density=dusk?.000155:.00031;
    }
    if(rain){
      directLight.color.setHex(0xf6f7ff);
      skyLight.color.setHex(0xd4e1ed);
      skyLight.groundColor.setHex(0x788f98);
      skyLight.intensity=1.51;
      scene.environmentIntensity=.26;
      scene.background.setHex(0xabbec9);
      scene.fog.color.setHex(0xa4b8c4);
      scene.fog.density=.00034;
    }
    lightTerrain?.(night, direction, rain);
    for (const glass of windows) glass.emissive.setHex(night ? 0xffb362 : twilight>0 ? 0x7a3c0f : 0);
    for (const lamp of lamps) lamp.visible = night;
    for (const [material, intensity] of lenses) material.emissiveIntensity = night ? intensity : 0;
  };
}
