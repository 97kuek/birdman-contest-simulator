import * as THREE from 'three';
import { terrainLighting } from './terrain/assets.js';
import { sunDirection } from './lake.js';

// A readable moonlit training scene. Lamp positions and moon bearing are artistic settings.
export function createDaylight({ scene, skyLight, directLight, platform, lake }) {
  const moonDirection = new THREE.Vector3(-.96, .116, -.16).normalize();
  let lightTerrain;
  const windows = new Set();
  const lamps = [], lenses = new Map();
  platform.traverse(part => {
    if (part.isPointLight) lamps.push(part);
    if (part.userData.platformRole === 'lampLens') {
      part.material = part.material.clone();
      lenses.set(part.material, part.material.emissiveIntensity);
    }
  });

  let current;
  scene.add(directLight.target);
  return function setNight(night, landscape, focus) {
    // Track the wings beyond the launch deck, keeping the sun angle constant.
    directLight.target.position.copy(focus);
    directLight.position.copy(focus).addScaledVector(night ? moonDirection : sunDirection, 60);
    if (landscape && !lightTerrain) {
      lightTerrain = terrainLighting(landscape, '#617a99');
      landscape.traverse(({ material }) => {
        if (material && /Hikone · (Glazing|Milk glass|Shoji paper)$/.test(material.name)) windows.add(material);
      });
      current = undefined;
    }
    if (current === night) return;
    current = night;
    const direction = night ? moonDirection : sunDirection;
    lake.setNight(night, direction);
    directLight.color.setHex(night ? 0xb9d8ff : 0xffedcd);
    directLight.intensity = night ? .84 : 3.65;
    skyLight.color.setHex(night ? 0xb6d2ff : 0xd0e6ff);
    skyLight.groundColor.setHex(night ? 0x687c91 : 0x8ab6c0);
    scene.environmentIntensity = night ? .063 : .43;
    skyLight.intensity = scene.environment ? (night ? .52 : 1.06) : (night ? .61 : 1.62);
    scene.background.setHex(night ? 0x516b83 : 0xb7d6de);
    scene.fog.color.setHex(night ? 0x2e4461 : 0x9cbfdc);
    scene.fog.density = night ? .000065 : .00008;
    lightTerrain?.(night, direction);
    for (const glass of windows) glass.emissive.setHex(night ? 0xffb362 : 0);
    for (const lamp of lamps) lamp.visible = night;
    for (const [material, intensity] of lenses) material.emissiveIntensity = night ? intensity : 0;
  };
}
