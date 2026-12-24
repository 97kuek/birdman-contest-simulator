import * as THREE from 'three';
import { loadVenueModel } from './authored-models.js';
import { createAircraftPose } from './aircraft-pose.js';
import { createCockpitDisplay } from './aircraft/display.js';
import { createRenAircraft } from './aircraft/ren-model.js';
import { loadAircraftTemplate } from './aircraft/model.js';
import { modelHull } from './collision-hull.js';
import { terrainLighting } from './terrain/assets.js';
import { WEATHER } from '../domain/weather.js';
import { phone } from './phone-profile.js';
import { addSkyReflection, createSkyDome } from './sky.js';
import { createRunwayWind } from './runway-wind.js';
import { createRunwayCrew } from './runway-crew.js';
import { addFujikawaTerrain } from './fujikawa-terrain.js';

export async function createFujikawaField(crewModel, cameraRig, describe, readTime, renderer) {
  const scene = new THREE.Scene();
  if (!phone && renderer.extensions.has('EXT_color_buffer_float')) addSkyReflection(scene, 0x82866a);
  scene.background = new THREE.Color();
  scene.fog = new THREE.FogExp2(0xcad7d8, 0.000018);
  const sky = new THREE.HemisphereLight(0xfffaf0, 0xc4c7ad, 1.9);
  const sun = new THREE.DirectionalLight(0xfff4db, 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 140 });
  sun.shadow.normalBias = .015;
  scene.add(sky, sun, sun.target);
  const lightOffset = new THREE.Vector3(-35, 62, 28);
  const lightDirection = lightOffset.clone().normalize();
  const [terrain, van, template] = await Promise.all([
    addFujikawaTerrain(scene, lightDirection),
    loadVenueModel('chase-van'), loadAircraftTemplate('ren'),
  ]);
  const { facility, landscape, riverTime } = terrain;
  const skyDome = createSkyDome(lightDirection, .52);
  skyDome.material.uniforms.clockTime = riverTime;
  scene.add(skyDome);
  const lightTerrain = terrainLighting(landscape, 0x7185a1);
  const aircraft = createRenAircraft(template);
  const hull = modelHull(aircraft);
  const modelBase = new THREE.Group();
  modelBase.add(aircraft);
  const crew = createRunwayCrew(crewModel, van);
  facility.add(modelBase, crew.group);
  let stoppedAt, stoppedSeconds;
  const runway = facility.userData.runway;
  const display = createCockpitDisplay(aircraft, {
    aircraftId: 'ren', describe, runway, northInCourse: -THREE.MathUtils.degToRad(runway.trueBearingDegrees),
  });
  const { pose } = createAircraftPose({ modelBase, aircraft, view: cameraRig.view, moveCamera: cameraRig.moveCamera, display });
  const updateWind = createRunwayWind(landscape);
  let period, windMode = 'calm';
  function setWeather(weather) {
    windMode = weather;
    // Advect clouds along the mean flow. The shared sky starts at (0.906, 0.423).
    const { field, headwind = 0, crosswind = 0 } = WEATHER[weather];
    const x = -(field?.cross ?? crosswind), z = field?.head ?? headwind;
    const angle = Math.atan2(z, x) - facility.rotation.y - Math.atan2(.423, .906);
    skyDome.material.uniforms.meanWind.value = Math.hypot(x, z);
    skyDome.material.uniforms.windRotation.value.set(Math.cos(angle), Math.sin(angle));
    const next = weather.split('-')[0];
    if (period === next) return;
    period = next;
    const night = next === 'night';
    skyDome.material.uniforms.nightScene.value = night ? 1 : 0;
    scene.background.setHex(night ? 0x334960 : 0xb8d9ef);
    scene.fog.color.setHex(night ? 0x4b6079 : 0xcad7d8);
    scene.environmentIntensity = night ? .063 : .43;
    sky.intensity = scene.environment ? (night ? .55 : 1.26) : (night ? .65 : 1.9);
    sky.color.setHex(night ? 0xb5cfff : 0xfffaf0);
    sun.color.setHex(night ? 0xb0cef8 : 0xfff4db);
    sun.intensity = night ? .9 : 2.3;
    lightTerrain(night, lightDirection);
  }
  // Link the field's shaders while its terrain textures are being uploaded.
  // Each large photo gets its own frame; small tiles share a short time slice.
  async function nextUploadFrame() {
    await new Promise(requestAnimationFrame);
    if (renderer.getContext().isContextLost()) {
      await new Promise(resolve => renderer.domElement.addEventListener('webglcontextrestored', resolve, { once: true }));
    }
  }
  await nextUploadFrame();
  renderer.compile(scene, cameraRig.camera);
  let pixels = 0, started = 0;
  for (const texture of terrain.textures) {
    const size = texture.image.width * texture.image.height;
    if (!started || pixels + size > 2_000_000 || performance.now() - started > 4) {
      await nextUploadFrame();
      pixels = 0;
      started = performance.now();
    }
    renderer.initTexture(texture);
    pixels += size;
  }
  let framePending;
  return {
    facility, modelBase, aircraft, display, scene, far: 65000, runwayOverview: true,
    hull, supportCar: crew.supportCar, answer: crew.answer,
    get supportCarSpeed() { return crew.supportCarSpeed; },
    get wingFollowersReleased() { return crew.wingFollowersReleased; },
    setWeather,
    nextFrame() {
      return framePending ??= new Promise(resolve => {
        scene.onAfterRender = () => {
          scene.onAfterRender = THREE.Scene.prototype.onAfterRender;
          requestAnimationFrame(() => { framePending = null; resolve(); });
        };
      });
    },
    pose(sample, phase = 'ready', seconds = 0) {
      updateWind(windMode, sample);
      pose(sample);
      crew.update(sample, phase, seconds, modelBase, windMode);
      stoppedAt = phase === 'landed' ? readTime() : null;
      stoppedSeconds = seconds;
      terrain.trackShadow(modelBase.position, sun.shadow.camera);
      modelBase.getWorldPosition(sun.target.position);
      sun.position.copy(sun.target.position).add(lightOffset);
    },
    update(now) {
      riverTime.value = now / 1000;
      skyDome.position.copy(cameraRig.camera.position);
      if (stoppedAt == null) return;
      const seconds = Math.min(30, Math.max(0, (now - stoppedAt) / 1000));
      crew.update(display.sample, 'landed', stoppedSeconds + seconds, modelBase, windMode);
      if (seconds === 30) stoppedAt = null;
    },
  };
}
