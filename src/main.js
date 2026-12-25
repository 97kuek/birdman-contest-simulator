import * as THREE from 'three';
import { waterImpact } from './domain/water-entry.js';
import { PLATFORM_YAW } from './domain/lake-waves.js';
import { createFlightClock } from './application/flight-clock.js';
import { FlightSession } from './application/flight-session.js';
import { createShoreline } from './domain/shoreline.js';
import { WIND_GRID_SIZE } from './domain/lake-breeze.js';
import { WEATHER, windAt } from './domain/weather.js';
import { byId } from './presentation/dom.js';
import { setupFlightSound } from './presentation/flight-sound.js';
import { setupMenuSound } from './presentation/menu-sound.js';
import { selectedWeather, setupTrials } from './presentation/flight-screen.js';
import { bindViewerControls, setupViewerShell, showCameraMode, trackViewportFraction } from './presentation/viewer-shell.js';
import { createAircraftPose } from './rendering/aircraft-pose.js';
import { loadAircraftTemplate } from './rendering/aircraft/model.js';
import { createCockpitDisplay } from './rendering/aircraft/display.js';
import { addSkyReflection } from './rendering/sky.js';
import { createDaylight } from './rendering/daylight.js';
import { createFlightRings } from './rendering/flight-rings.js';
import { finishPilot } from './rendering/people.js';
import { createChaseBoat } from './rendering/chase-boat.js';
import { modelHull } from './rendering/collision-hull.js';
import { loadAuthoredModel, loadVenueModel } from './rendering/authored-models.js';
import { createLaunchCrew } from './rendering/crew.js';
import { createFlightLens } from './rendering/flight-lens.js';
import { createFlightCamera } from './rendering/flight-camera.js';
import { createFlightTrail } from './rendering/flight-trail.js';
import { addLakeAndSky, lakeReflectionLayer, sunDirection } from './rendering/lake.js';
import { phone, phoneResolution, parkedPasses } from './rendering/phone-profile.js';
import { loadLandscape } from './rendering/landscape.js';
import { terrainAssets } from './rendering/terrain/assets.js';
import { bindLaunchButton } from './presentation/launch-button.js';
import { deckHeight } from './rendering/launch-deck.js';
import { createFlagInset } from './presentation/flag-inset.js';
import { createPlatformFlag } from './rendering/platform-flag.js';
import { createPlatform } from './rendering/platform.js';

setupViewerShell();
setupMenuSound();
const sound = setupFlightSound();
const host = byId('canvas-host');
const drawWindOffset = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * WIND_GRID_SIZE;

function enableReflection(group) {
  group.traverse(part => part.layers.enable(lakeReflectionLayer));
}

async function start() {
  const renderer = new THREE.WebGLRenderer({
    antialias: true, alpha: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance',
  });
  const flightClock = createFlightClock(() => performance.now());
  const sources = byId('source-dialog'), recovery = byId('graphics-recovery');
  const settings = byId('sound-options');
  const menu = byId('camera-hud-toggle');
  let workshop;
  let trials, graphicsState = 'ready';
  function syncPause() {
    const paused = graphicsState !== 'ready' || sources.open || workshop?.open || menu.getAttribute('aria-expanded') === 'true' || settings.matches(':popover-open') || document.hidden;
    if (paused === flightClock.paused) return;
    flightClock.setPaused(paused);
    if (paused) {
      trials?.suspendInput();
      sound.silence();
    }
  }
  new MutationObserver(syncPause).observe(menu, { attributes: true, attributeFilter: ['aria-expanded'] });
  settings.addEventListener('toggle', syncPause);
  document.addEventListener('visibilitychange', syncPause);
  new MutationObserver(syncPause).observe(sources, { attributes: true, attributeFilter: ['open'] });
  syncPause();
  recovery.oncancel = event => event.preventDefault();
  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    graphicsState = 'lost';
    delete host.dataset.ready;
    syncPause();
    if (!recovery.open) recovery.showModal();
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    graphicsState = 'redraw';
    workshop?.invalidate();
  });
  host.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', '機体と松原湖岸の3Dモデル。ドラッグで回転、ホイールで拡大縮小');
  const compact = matchMedia('(pointer:coarse) and (max-width:1000px)').matches;
  const resolution = phone ? phoneResolution(window.devicePixelRatio) : null;
  renderer.setPixelRatio(resolution ? resolution(0, host.clientWidth, host.clientHeight) : Math.min(window.devicePixelRatio, compact ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb7d6de);
  scene.fog = new THREE.FogExp2(0xd2dfda, 0.00009);
  const ambient = new THREE.HemisphereLight(0xfffaf0, 0xb5cfcf, 2.15);
  ambient.layers.enable(lakeReflectionLayer);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
  sun.position.copy(sunDirection).multiplyScalar(60);
  sun.layers.enable(lakeReflectionLayer);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 0.5, far: 120 });
  const shadowSize = phone ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.normalBias = 0.017;
  sun.shadow.bias = phone ? -0.00092 : -0.00047;
  scene.add(sun);

  if (!phone && renderer.extensions.has('EXT_color_buffer_float')) addSkyReflection(scene, 0x327696);
  const lake = addLakeAndSky(scene, compact);
  const facility = new THREE.Group();
  facility.rotation.y = PLATFORM_YAW;
  scene.add(facility);
  // The collision boundary is small and independent of the scenery mesh.
  // Let the pilot inspect the aircraft while the shoreline streams in.
  let landscape;
  const setLaunchState = bindLaunchButton(byId('launch'), async () => {
    const group = await loadLandscape();
    enableReflection(group);
    lake.setShallows(group.userData.shallows);
    scene.add(group);
    landscape = group;
  }, () => trials.aim(), console.error, 'この機体で行く');
  const assets = [
    loadVenueModel('biwa-platform'),
    loadAuthoredModel('ground-crew'), loadVenueModel('chase-boat'),
    import('./rendering/aircraft.js'),
    terrainAssets('terrain').json('flight-shore.json'),
  ];
  // Count resolved assets and the first rendered frame, independently of streaming scenery.
  const progress = byId('startup-progress');
  progress.max = assets.length + 1;
  function showStep(step) {
    if (progress.hidden) return;
    progress.value = step;
    byId('startup-step').textContent = step + ' / ' + progress.max;
    byId('startup-message').textContent = step < assets.length ? '機体と会場を読み込み中…' : '景色を描画中…';
  }
  showStep(0);
  const [platformModel, crewModel, boatModel, { createAircraft }, shoreRings] = await Promise.all(
    assets.map(async asset => {
      const loaded = await asset;
      showStep(progress.value + 1);
      return loaded;
    })
  );
  const platform = createPlatform({ shoreDistance: 168 }, platformModel);
  const flag = createPlatformFlag(platform);
  const flagInset = createFlagInset(byId('flag-inset'));
  facility.add(platform);
  enableReflection(platform);
  platform.traverse(part => {
    if (part.isMesh) {
      if (part.material.map) part.material.map.anisotropy = 8;
      part.receiveShadow = true;
      part.castShadow = true;
    }
  });
  const modelBase = new THREE.Group();
  modelBase.position.set(0, deckHeight(3) + 0.04, 3);
  facility.add(modelBase);
  const ryukai = createAircraft();
  let current;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let marks;
  const boat = createChaseBoat(boatModel);
  facility.add(boat.group);
  enableReflection(boat.group);
  boat.update(null, 0, 0);
  const cameraRig = createFlightCamera({
    canvas: renderer.domElement, facility, modelBase, aircraft: ryukai, boat, reduceMotion, waterContact: () => trials?.cameraAtWater,
    groundAt: (x, z) => landscape?.ceiling.at(x, z) ?? 0,
    preparing: () => !byId('flight-settings').hidden, visibleTrackFraction: () => trackViewportFraction(host), onViewChange: showCameraMode,
  });
  bindViewerControls(host, renderer, cameraRig, () => workshop?.invalidate());
  const { camera, view, setView, startLandingCamera, moveCamera } = cameraRig;
  const listenerRight = new THREE.Vector3();
  const motorPosition = new THREE.Vector3(), wheelPosition = new THREE.Vector3();
  let lastFrame = -Infinity, sceneTime = 0, lastImpactRun;
  const sceneStart = flightClock.now();
  const impactDirection = new THREE.Vector3(), impactPoint = new THREE.Vector3();
  const refreshPasses = phone && parkedPasses(camera);
  const renderScene = createFlightLens(renderer, phone);
  function draw(exposure = 0) {
    if (refreshPasses) {
      const parked = document.body.dataset.stage === 'setup' && graphicsState === 'ready';
      const refresh = refreshPasses(lastFrame, parked ? current : null, document.body.dataset.period, landscape);
      renderer.shadowMap.autoUpdate = refresh;
      lake.refreshReflection(refresh);
    }
    const speed = current.display.sample?.groundSpeed ?? 0;
    const travel = view() === 'pilot' && !reduceMotion.matches ? speed * Math.min(.018, exposure) : 0;
    renderScene(scene, camera, lastFrame, document.body.dataset.period === 'night', travel);
    landscape?.streamTown?.(camera, lastFrame);
    if (landscape && !host.dataset.ready && !renderer.getContext().isContextLost()) host.dataset.ready = 'true';
  }
  const cockpitView = document.querySelector('[data-view="pilot"]');
  function renderFrame(timestamp) {
    if (graphicsState === 'lost' || renderer.getContext().isContextLost()) return;
    if (graphicsState === 'redraw') {
      // Three restores its GPU resources on the first draw. Keep physics and
      // controls paused until the last known aircraft pose is visible again.
      draw();
      if (renderer.getContext().isContextLost()) return;
      graphicsState = 'ready';
      recovery.close();
      syncPause();
      lastFrame = timestamp;
      return;
    }
    if (timestamp - lastFrame < 30) return;
    if (resolution) {
      const ratio = resolution(timestamp - lastFrame, host.clientWidth, host.clientHeight);
      if (ratio !== renderer.getPixelRatio()) {
        renderer.setPixelRatio(ratio);
        camera.userData.renderHeight = renderer.domElement.height;
        workshop?.invalidate();
      }
    }
    // Half-frame exposure, capped during slow frames and tab switches.
    const frameSeconds = Math.min(100, timestamp - lastFrame) / 1000;
    lastFrame = timestamp;
    const now = flightClock.now();
    sceneTime = (now - sceneStart) / 1000;
    trials.tick(now);
    if (cockpitView.disabled !== trials.cameraAtWater) cockpitView.disabled = trials.cameraAtWater;
    const exposure = .5 * frameSeconds * trials.motionRate;
    const visualTime = reduceMotion.matches ? 0 : trials.waveTime();
    const route = trials.boatRoute(now);
    const { sample, instruments } = current.display;
    marks?.update(trials.ringLeg, sceneTime, reduceMotion.matches, trials.courseId);
    const weatherMode = trials.weather;
    const weather = WEATHER[weatherMode];
    const windTime = sample?.windTime ?? sample?.t ?? 0;
    const offset = sample?.gustOffset ?? 0;
    // Reduced motion freezes decorative ripples, but the physical contact plane still follows the sample.
    const waveClock = reduceMotion.matches ? windTime : trials.surfaceTime(windTime);
    const indoor = workshop && (workshop.open || document.body.dataset.stage === 'setup');
    if (indoor || trials.transportTime != null) sound.update(trials.soundPhase,sample,instruments,view(),0,0,0,0);
    if (indoor) {
      renderer.shadowMap.autoUpdate = true;
      workshop.draw(current,(lens,room) => renderScene(room,lens,timestamp,false,0));
      if (landscape && !host.dataset.ready) host.dataset.ready='true';
      return;
    }
    workshop?.invalidate();
    const airflow = flag.update(weatherMode, offset, windTime, visualTime);
    if (trials.transportTime != null) {
      const night = weather.period === 'night';
      const render = (lens, focus) => {
        lens.updateWorldMatrix(true,false);
        focus.getWorldPosition(wheelPosition);
        setNight(night,landscape,wheelPosition);
        lake.update(lens,wheelPosition,{ visualTime,waveClock,weather,fluctuation:0,angle:0,offset,age:-1,
          platformYaw:facility.rotation.y,heading:0 });
        renderer.shadowMap.autoUpdate = true;
        lake.refreshReflection(true);
        renderScene(scene,lens,timestamp,night,0);
        if (landscape && !renderer.getContext().isContextLost()) host.dataset.ready='true';
      };
      current.crew.group.visible=false;
      workshop.transport(current,trials.transportTime,host.clientWidth/host.clientHeight,render);
      current.crew.group.visible=true;
      return;
    }
    const boatSpeed = boat.update(route.samples, route.time, waveClock, firstLand, route.stopTime,
      reduceMotion.matches ? undefined : weatherMode, offset);
    lake.setWake(boat.wakeOrigin, THREE.MathUtils.smoothstep(boatSpeed, 0.4, 6));
    cameraRig.update();
    current.model.userData.exposeRotor?.(camera, sample?.rpm, exposure);
    const range = camera.position.distanceTo(boat.engineOrigin.getWorldPosition(motorPosition));
    listenerRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const boatSide = motorPosition.sub(camera.position).dot(listenerRight) / Math.max(range, .01);
    sound.update(trials.soundPhase, sample, instruments, view(), range, boatSpeed,
      camera.position.distanceTo(modelBase.getWorldPosition(wheelPosition)), boatSide);
    const period = weather.period ?? 'day';
    if (document.body.dataset.period !== period) document.body.dataset.period = period;
    setNight(period === 'night', landscape, wheelPosition);
    flagInset(trials.showFlag, flag, airflow, sample?.heading ?? 0);
    const age = reduceMotion.matches ? -1 : trials.contactAge(now);
    const run = trials.contactRun;
    if (age >= 0 && run && run !== lastImpactRun) {
      const contact = run.samples.at(-1);
      impactDirection.set(Math.sin(contact.track), 0, -Math.cos(contact.track)).transformDirection(facility.matrixWorld);
      facility.localToWorld(impactPoint.set(run.contactRight, contact.contactLevel ?? 0, -run.contactForward));
      const { strikeSpeed, startTime, waves } = waterImpact(contact);
      lake.touch(impactPoint, impactDirection, strikeSpeed, {
        weather: run.weather, gustOffset: contact.gustOffset, startTime, pathLength: contact.pathLength,
        groundSpeed: contact.groundSpeed, wing: Math.abs(contact.contactSide ?? 0)>1, waveFlow: contact.waveAir && waves?.airAt,
      });
      lastImpactRun = run;
    }
    const fluctuation = !weather.field && weather.gustSpeed ? windAt(weatherMode, 150, windTime).headwind - weather.lakeWindSpeed : 0;
    const angle = Math.atan2(weather.field?.cross ?? weather.crosswind ?? 0, weather.field?.head ?? weather.headwind ?? 1);
    lake.update(camera, wheelPosition, {
      visualTime, waveClock, weather, fluctuation, angle, offset, age, splashes: sample?.splashes,
      platformYaw: facility.rotation.y, heading: sample?.heading ?? 0,
    });
    draw(exposure);
  }

  const setNight = createDaylight({ scene, skyLight: ambient, directLight: sun, platform, lake });
  const firstLand = createShoreline(shoreRings, facility.rotation.y);
  const describe = text => renderer.domElement.setAttribute('aria-description', text);
  const fleet = new Map();
  const { setupWorkshop } = await import('./workshop.js');
  workshop = setupWorkshop(syncPause,facility,crewModel,host);
  async function loadAircraft(id, design) {
    let model = ryukai;
    if (workshop && id === 'custom') {
      design ??= workshop.design;
      model = workshop.aircraft(design);
    } else if (id === 'qx25') {
      const [builder, template] = await Promise.all([import('./rendering/aircraft/qx25-model.js'), loadAircraftTemplate(id)]);
      model = builder.createQx25Aircraft(template);
    } else if (import.meta.env.DEV && id === 'ren') {
      const [builder, template] = await Promise.all([
        import('./rendering/aircraft/ren-model.js'), loadAircraftTemplate(id),
      ]);
      model = builder.createRenAircraft(template);
      marks = createFlightRings();
      enableReflection(marks.group);
      facility.add(marks.group);
    }
    const previous = fleet.get(id);
    if (!previous) finishPilot(model);
    const crew = previous?.crew ?? createLaunchCrew(crewModel, id === 'custom' ? 'ryukai' : id);
    enableReflection(model);
    enableReflection(crew.group);
    const hull = modelHull(model);
    const session = new FlightSession(hull, selectedWeather(), drawWindOffset, firstLand, id, platform.userData.contact(hull), { design });
    const display = previous?.display ?? createCockpitDisplay(model, { aircraftId: id, northInCourse: facility.rotation.y, shoreRings, describe,
      courseSelected: () => trials?.selectedCourse });
    const aircraftPose = createAircraftPose({ modelBase, aircraft: model, crew, view, moveCamera, display });
    return { model, crew, session, display, aircraftPose };
  }
  async function selectAircraft(id, design) {
    if (design || !fleet.has(id)) fleet.set(id, await loadAircraft(id, design));
    const entry = fleet.get(id);
    if (current !== entry) {
      current?.model.removeFromParent();
      current?.crew.group.removeFromParent();
      current = entry;
      modelBase.add(current.model);
      facility.add(current.crew.group);
      cameraRig.setAircraft(current.model);
    }
    current.display.invalidate();
    return current;
  }
  trials = setupTrials({
    ...await selectAircraft(workshop.hasSharedDesign ? 'custom' : 'ryukai'), selectAircraft, setLaunchState, workshop, setView, view, startLandingCamera,
    distanceToBoat: s => Math.hypot(s.right - boat.group.position.x, s.forward + boat.group.position.z),
    crewAnswer: (side, time) => current.crew.answer(side, time),
    crewTime: time => current.crew.update(current.session.launch, time, (side, contact) => sound.step(side, contact, view())),
    playSplash: sample => sound.splash(sample),
    makeTrail: (run, color) => createFlightTrail(run, color, facility),
    sceneSeconds: () => sceneTime, flightClock,
  });
  renderFrame(performance.now());
  renderer.setAnimationLoop(renderFrame);
  showStep(progress.max);
  byId('startup-message').textContent = '準備完了';
  byId('startup').inert = true;
  document.dispatchEvent(new Event('flight-ready'));
  for (const panel of document.querySelectorAll('.topbar, .workspace')) panel.inert = false;
  if (workshop.hasSharedDesign) workshop.openSharedDesign();
}

start().catch(error => {
  console.error(error);
  byId('startup-message').textContent = '3Dを準備できませんでした';
  byId('startup-progress').hidden = byId('startup-step').hidden = true;
  byId('startup-retry').hidden = false;
});
