import * as THREE from 'three';
import { waterImpact } from './domain/water-entry.js';
import { PLATFORM_YAW } from './domain/lake-waves.js';
import { createFlightClock } from './application/flight-clock.js';
import { FlightSession } from './application/flight-session.js';
import { isOnPavement } from './domain/runway-support.js';
import { createShoreline } from './domain/shoreline.js';
import { WIND_GRID_SIZE } from './domain/lake-breeze.js';
import { WEATHER, windAt } from './domain/weather.js';
import { byId } from './presentation/dom.js';
import { rollingSound } from './presentation/runway-sound.js';
import { setupFlightSound } from './presentation/flight-sound.js';
import { selectedWeather, setupTrials } from './presentation/flight-screen.js';
import { bindViewerControls, setupViewerShell, showCameraMode, trackViewportFraction } from './presentation/viewer-shell.js';
import { createAircraftPose } from './rendering/aircraft-pose.js';
import { loadAircraftTemplate } from './rendering/aircraft/model.js';
import { createCockpitDisplay } from './rendering/aircraft/display.js';
import { createDaylight } from './rendering/daylight.js';
import { createPracticeBuoys } from './rendering/practice-buoys.js';
import { createChaseBoat } from './rendering/chase-boat.js';
import { modelHull } from './rendering/collision-hull.js';
import { loadAuthoredModel, loadVenueModel } from './rendering/authored-models.js';
import { createLaunchCrew } from './rendering/crew.js';
import { createFlightCamera } from './rendering/flight-camera.js';
import { createFlightTrail } from './rendering/flight-trail.js';
import { addLakeAndSky, lakeReflectionLayer, sunDirection } from './rendering/lake.js';
import { addLandscape } from './rendering/landscape.js';
import { deckHeight } from './rendering/launch-deck.js';
import { createFlagInset } from './presentation/flag-inset.js';
import { createPlatformFlag } from './rendering/platform-flag.js';
import { createPlatform } from './rendering/platform.js';

setupViewerShell();
const rotorMode = new URLSearchParams(location.search).get('rotor');
const sound = setupFlightSound();
const host = byId('canvas-host');
const status = byId('loading');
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
  let trials, graphicsState = 'ready';
  function syncPause() {
    const paused = graphicsState !== 'ready' || sources.open || document.hidden;
    if (paused === flightClock.paused) return;
    flightClock.setPaused(paused);
    if (paused) {
      trials?.suspendInput();
      sound.silence();
    }
  }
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
  });
  host.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', '機体と松原湖岸の3Dモデル。ドラッグで回転、ホイールで拡大縮小');
  const compact = matchMedia('(pointer:coarse) and (max-width:1000px)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, compact ? 1.5 : 2));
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
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.017;
  sun.shadow.bias = -0.00022;
  scene.add(sun);

  const lake = addLakeAndSky(scene, compact);
  const facility = new THREE.Group();
  facility.rotation.y = PLATFORM_YAW;
  scene.add(facility);
  const [platformModel, crewModel, boatModel, { createAircraft }, landscape] = await Promise.all([
    loadVenueModel('biwa-platform'),
    loadAuthoredModel('ground-crew'), loadVenueModel('chase-boat'),
    import('./rendering/aircraft.js'),
    addLandscape(scene),
  ]);
  const platform = createPlatform({ shoreDistance: 168 }, platformModel);
  const flag = createPlatformFlag(platform);
  const flagInset = createFlagInset(byId('flag-inset'));
  facility.add(platform);
  enableReflection(platform);
  platform.traverse(part => {
    if (part.isMesh) {
      part.receiveShadow = true;
      part.castShadow = true;
    }
  });
  const modelBase = new THREE.Group();
  modelBase.position.set(0, deckHeight(3) + 0.04, 3);
  facility.add(modelBase);
  const ryukai = createAircraft();
  let current, field, fieldPromise;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let marks;
  const boat = createChaseBoat(boatModel);
  facility.add(boat.group);
  enableReflection(boat.group);
  boat.update(null, 0, 0);
  const cameraRig = createFlightCamera({
    canvas: renderer.domElement, facility, modelBase, aircraft: ryukai, boat, reduceMotion, waterContact: () => trials?.cameraAtWater,
    preparing: () => !byId('flight-settings').hidden, visibleTrackFraction: () => trackViewportFraction(host), onViewChange: showCameraMode,
  });
  bindViewerControls(host, renderer, cameraRig);
  const { camera, view, setView, startLandingCamera, moveCamera } = cameraRig;
  const motorPosition = new THREE.Vector3(), wheelPosition = new THREE.Vector3();
  let lastFrame = -Infinity, sceneTime = 0, lastImpactRun;
  const sceneStart = flightClock.now();
  const impactDirection = new THREE.Vector3(), impactPoint = new THREE.Vector3();
  function renderFrame(timestamp) {
    if (graphicsState === 'lost' || renderer.getContext().isContextLost()) return;
    if (graphicsState === 'redraw') {
      // Three restores its GPU resources on the first draw. Keep physics and
      // controls paused until the last known aircraft pose is visible again.
      renderer.render(field?.scene ?? scene, camera);
      if (renderer.getContext().isContextLost()) return;
      graphicsState = 'ready';
      host.dataset.ready = 'true';
      recovery.close();
      syncPause();
      lastFrame = timestamp;
      return;
    }
    if (timestamp - lastFrame < 30) return;
    // Half-frame exposure, capped during slow frames and tab switches.
    const frameSeconds = Math.min(100, timestamp - lastFrame) / 1000;
    lastFrame = timestamp;
    const now = flightClock.now();
    sceneTime = (now - sceneStart) / 1000;
    trials.tick(now);
    const exposure = .5 * frameSeconds * trials.motionRate;
    if (field) {
      field.update(now);
      cameraRig.update();
      const { sample, instruments } = field.display;
      field.aircraft.userData.exposeRotor(camera, sample.rpm, exposure);
      field.supportCar.getWorldPosition(motorPosition);
      camera.worldToLocal(motorPosition);
      field.modelBase.getWorldPosition(wheelPosition);
      const wheelRange = camera.position.distanceTo(wheelPosition);
      sound.update(trials.soundPhase, sample, instruments, view(), Infinity, 0, {
        ...rollingSound(sample), wheelRange,
        carOnPavement: isOnPavement(field.supportCar.position.x, -field.supportCar.position.z),
        carPosition: motorPosition, carSpeed: field.supportCarSpeed,
      }, wheelRange);
      renderer.render(field.scene, camera);
      return;
    }
    const visualTime = reduceMotion.matches ? 0 : trials.waveTime();
    const route = trials.boatRoute(now);
    const { sample, instruments } = current.display;
    const weatherMode = trials.weather;
    const weather = WEATHER[weatherMode];
    const windTime = sample?.windTime ?? sample?.t ?? 0;
    const offset = sample?.gustOffset ?? 0;
    // Reduced motion freezes decorative ripples, but the physical contact plane still follows the sample.
    const waveClock = reduceMotion.matches ? windTime : trials.surfaceTime(windTime);
    const boatSpeed = boat.update(route.samples, route.time, waveClock, firstLand, route.stopTime,
      reduceMotion.matches ? undefined : weatherMode, offset);
    lake.setWake(boat.wakeOrigin, THREE.MathUtils.smoothstep(boatSpeed, 0.4, 6));
    cameraRig.update();
    current.model.userData.exposeRotor?.(camera, sample?.rpm, exposure);
    const range = camera.position.distanceTo(boat.engineOrigin.getWorldPosition(motorPosition));
    sound.update(trials.soundPhase, sample, instruments, view(), range, boatSpeed, null,
      camera.position.distanceTo(modelBase.getWorldPosition(wheelPosition)));
    const period = weather.period ?? 'day';
    if (document.body.dataset.period !== period) document.body.dataset.period = period;
    setNight(period === 'night');
    const airflow = flag.update(weatherMode, offset, windTime, visualTime);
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
        groundSpeed: contact.groundSpeed, waveFlow: contact.waveAir && waves?.airAt,
      });
      lastImpactRun = run;
    }
    const fluctuation = !weather.field && weather.gustSpeed ? windAt(weatherMode, 150, windTime).headwind - weather.lakeWindSpeed : 0;
    const angle = Math.atan2(weather.field?.cross ?? weather.crosswind ?? 0, weather.field?.head ?? weather.headwind ?? 1);
    lake.update(camera, wheelPosition, {
      visualTime, waveClock, weather, fluctuation, angle, offset, age, splashes: sample?.splashes,
      platformYaw: facility.rotation.y, heading: sample?.heading ?? 0,
    });
    renderer.render(scene, camera);
  }

  enableReflection(landscape);
  const setNight = createDaylight({ scene, skyLight: ambient, directLight: sun, platform, landscape, lake });
  lake.setShallows(landscape.userData.shallows);
  const firstLand = createShoreline(landscape.userData.shoreRings, facility.rotation.y);
  const describe = text => renderer.domElement.setAttribute('aria-description', text);
  const fleet = new Map();
  async function loadAircraft(id) {
    let model = ryukai;
    if (id === 'qx25') {
      const [builder, template] = await Promise.all([import('./rendering/aircraft/qx25-model.js'), loadAircraftTemplate(id)]);
      model = builder.createQx25Aircraft(template);
    } else if (id === 'ren') {
      const [builder, template, buoy] = await Promise.all([
        import('./rendering/aircraft/ren-model.js'), loadAircraftTemplate(id), loadAuthoredModel('practice-buoy'),
      ]);
      model = builder.createRenAircraft(template);
      marks = createPracticeBuoys(buoy);
      enableReflection(marks);
      facility.add(marks);
    }
    const crew = createLaunchCrew(crewModel, id);
    enableReflection(model);
    enableReflection(crew.group);
    const hull = modelHull(model);
    const session = new FlightSession(hull, selectedWeather(), drawWindOffset, firstLand, id, platform.userData.contact(hull), { rotorMode });
    const display = createCockpitDisplay(model, { aircraftId: id, northInCourse: facility.rotation.y, describe });
    const aircraftPose = createAircraftPose({ modelBase, aircraft: model, crew, view, moveCamera, display });
    return { model, crew, session, display, aircraftPose };
  }
  async function selectAircraft(id) {
    if (!fleet.has(id)) fleet.set(id, await loadAircraft(id));
    const entry = fleet.get(id);
    if (marks) marks.visible = id === 'ren';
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
    ...await selectAircraft('ryukai'), selectAircraft, setView, view, startLandingCamera, drawWindOffset,
    loadField() {
      fieldPromise ??= Promise.all([import('./rendering/fujikawa-field.js'), import('./application/runway-trial.js')])
        .then(async ([{ createFujikawaField }, { createRunwayTrial }]) => {
          const site = await createFujikawaField(crewModel, cameraRig,
            describe, flightClock.now, renderer);
          return Object.assign(site, { trial: (weather, offset) => createRunwayTrial(site.hull, weather, offset, { preSpin: true, rotorMode }) });
        })
        .catch(error => { fieldPromise = null; throw error; });
      return fieldPromise;
    },
    useField(next) {
      field = next;
      (field ?? current).display.invalidate();
      cameraRig.setSite(field ?? { facility, modelBase, aircraft: current.model });
      const label = field ? '富士川滑空場と機体の3Dビュー' : '松原湖岸と機体の3Dビュー';
      byId('viewer').setAttribute('aria-label', label);
      renderer.domElement.setAttribute('aria-label', label + '。俯瞰視点ではドラッグで回転、ホイールで拡大縮小');
      if (field) byId('flag-inset').hidden = true;
    },
    distanceToBoat: s => Math.hypot(s.right - boat.group.position.x, s.forward + boat.group.position.z),
    crewAnswer: (side, time) => current.crew.answer(side, time),
    crewTime: time => current.crew.update(current.session.launch, time, (side, contact) => sound.step(side, contact, view())),
    playSplash: sample => sound.splash(sample),
    soundHorn: () => sound.horn(),
    makeTrail: (run, color) => createFlightTrail(run, color, facility),
    sceneSeconds: () => sceneTime, flightClock,
  });
  renderFrame(performance.now());
  renderer.setAnimationLoop(renderFrame);
  status.hidden = true;
  if (graphicsState === 'ready' && !renderer.getContext().isContextLost()) host.dataset.ready = 'true';
}

start().catch(error => {
  console.error(error);
  status.textContent = '3Dシーンを読み込めませんでした。WebGL対応ブラウザで再読み込みしてください。';
});
