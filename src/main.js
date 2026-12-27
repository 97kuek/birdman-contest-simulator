import { isPowered } from './domain/aircraft-kind.js';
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
import { setupPhonePortrait } from './presentation/phone-portrait.js';
import { setupGlideCourse } from './presentation/glide-course.js';
import { courseMarkers } from './rendering/glide-rings.js';
import { previewGhost, selectedWeather, setupTrials } from './presentation/flight-screen.js';
import { bindViewerControls, setupViewerShell, showCameraMode, trackViewportFraction } from './presentation/viewer-shell.js';
import { createAircraftPose } from './rendering/aircraft-pose.js';
import { loadAircraftTemplate } from './rendering/aircraft/model.js';
import { createCockpitDisplay } from './rendering/aircraft/display.js';
import { addSkyReflection } from './rendering/sky.js';
import { marshalLaunch, regatta } from './rendering/regatta.js';
import { lakeFestival } from './rendering/lake-festival.js';
import { createDaylight } from './rendering/daylight.js';
import { createTrialBuoys } from './rendering/trial-buoys.js';
import { recoveryScene } from './rendering/recovery.js';
import { crewStyle, prepareCrewStyle } from './rendering/crew-style.js';
import { finishPilot } from './rendering/people.js';
import { createChaseBoat } from './rendering/chase-boat.js';
import { modelHull } from './rendering/collision-hull.js';
import { loadAuthoredModel, loadVenueModel } from './rendering/authored-models.js';
import { createLaunchCrew } from './rendering/crew.js';
import { departureCues, glideCues, splashCues } from './application/flight-feel.js';
import { canopyFrame } from './rendering/canopy-rain.js';
import { createFlightLens } from './rendering/flight-lens.js';
import { createFlightCamera } from './rendering/flight-camera.js';
import { courseFleet } from './rendering/course-fleet.js';
import { distanceCourse } from './rendering/distance-course.js';
import { createTrialGhost } from './rendering/trial-ghost.js';
import { createFlightTrail } from './rendering/flight-trail.js';
import { addLakeAndSky, lakeReflectionLayer, sunDirection } from './rendering/lake.js';
import { renderBudget, gpuClock, adaptiveQuality } from './rendering/render-budget.js';
import { frameMonitor, phone, parkedPasses, deckPasses } from './rendering/phone-profile.js';
import { loadLandscape } from './rendering/landscape.js';
import { terrainAssets } from './rendering/terrain/assets.js';
import { bindLaunchButton } from './presentation/launch-button.js';
import { deckHeight } from './rendering/launch-deck.js';
import { createPlatformFlag } from './rendering/platform-flag.js';
import { createPlatform } from './rendering/platform.js';

setupViewerShell();
setupMenuSound();
const sound = setupFlightSound();
const portraitNotice = byId('portrait-notice');
if (phone) setupPhonePortrait(portraitNotice);
const host = byId('canvas-host');
const drawWindOffset = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * WIND_GRID_SIZE;

function enableReflection(group) {
  group.traverse(part => { if (!part.userData.omitReflection) part.layers.enable(lakeReflectionLayer); });
}

async function start() {
  const renderer = new THREE.WebGLRenderer({
    antialias: true, alpha: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance',
  });
  const budget = renderBudget(renderer.capabilities, phone, navigator);
  const gpu = gpuClock(renderer.getContext());
  const flightClock = createFlightClock(() => performance.now());
  const sources = byId('source-dialog'), recovery = byId('graphics-recovery');
  const settings = byId('sound-options');
  const menu = byId('camera-hud-toggle');
  let workshop;
  let trials, graphicsState = 'ready';
  function syncPause() {
    const paused = byId('leave-match').open || portraitNotice.open || graphicsState !== 'ready' || sources.open || workshop?.open ||
      menu.getAttribute('aria-expanded') === 'true' || settings.matches(':popover-open') || document.hidden;
    if (paused === flightClock.paused) return;
    flightClock.setPaused(paused);
    document.body.toggleAttribute('data-flight-paused',paused);
    if (paused) {
      trials?.suspendInput();
      sound.silence();
    }
  }
  new MutationObserver(syncPause).observe(menu, { attributes: true, attributeFilter: ['aria-expanded'] });
  new MutationObserver(syncPause).observe(byId('leave-match'), {attributes:true, attributeFilter:['open']});
  settings.addEventListener('toggle', syncPause);
  document.addEventListener('visibilitychange', syncPause);
  document.addEventListener('portraitchange', syncPause);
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
    gpu.reset();
    graphicsState = 'redraw';
    workshop?.invalidate();
  });
  host.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', '機体と松原湖岸の3Dモデル。ドラッグで回転、ホイールで拡大縮小');
  const compact = budget.compact;
  const resolution = adaptiveQuality(budget, window.devicePixelRatio);
  let quality = resolution(0,host.clientWidth,host.clientHeight);
  renderer.setPixelRatio(quality.ratio);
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
  const shadowSize = budget.shadow;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.normalBias = 0.017;
  sun.shadow.bias = compact ? -0.00092 : -0.00047;
  scene.add(sun);

  if (!compact && renderer.extensions.has('EXT_color_buffer_float')) addSkyReflection(scene, 0x327696);
  const lake = addLakeAndSky(scene, compact, budget.reflection);
  const facility = new THREE.Group();
  facility.rotation.y = PLATFORM_YAW;
  scene.add(facility);
  // The collision boundary is small and independent of the scenery mesh.
  // Let the pilot inspect the aircraft while the shoreline streams in.
  let landscape, beginScenery;
  const firstFrame = new Promise(resolve => { beginScenery = resolve; });
  const setLaunchState = bindLaunchButton(byId('launch'), async () => {
    await firstFrame;
    const group = await loadLandscape(compact);
    enableReflection(group);
    lake.setShallows(group.userData.shallows);
    scene.add(group);
    landscape = group;
  }, () => trials.aim(), console.error, 'スタート');
  const assets = [
    loadVenueModel('biwa-platform'),
    loadAuthoredModel('ground-crew'), loadVenueModel('chase-boat'),
    import('./rendering/aircraft.js'),
    terrainAssets('terrain').json('flight-shore.json'),
    import('./workshop.js'),
    prepareCrewStyle(),
  ];
  // Count resolved assets and the first rendered frame, independently of streaming scenery.
  const progress = byId('startup-progress');
  progress.max = assets.length + 1;
  function showStep(step) {
    if (progress.hidden) return;
    progress.value = step;
    byId('startup-message').textContent = step < assets.length ? '機体とチームを準備中' : '組立場を準備中';
    byId('startup').style.setProperty('--route', (100 * step / progress.max) + '%');
  }
  showStep(0);
  const [platformModel, crewModel, boatModel, { createAircraft }, shoreRings, { setupWorkshop }] = await Promise.all(
    assets.map(async asset => {
      const loaded = await asset;
      showStep(progress.value + 1);
      return loaded;
    })
  );
  const platform = createPlatform({ shoreDistance: 168 }, platformModel);
  const flag = createPlatformFlag(platform);
  let club;
  import('./rendering/lake-club.js').then(({lakeClub})=>{
    club=lakeClub(facility);
  }).catch(error=>console.warn('吹き流しを読み込めませんでした',error));
  const festival=lakeFestival();
  const sails=regatta();
  const marshal=marshalLaunch();
  facility.add(platform,festival,sails,marshal);
  // Shoreline detail can arrive while the player picks a glider. Never
  // hold up flight controls for a decorative mesh on a slow connection.
  let life, lakeTick=-1, lifeWeather;
  import('./rendering/lake-life.js').then(({lakeLife})=>{
    life=lakeLife(phone);
    life.visible=false;
    facility.add(life);
  }).catch(error=>console.warn('湖上の艇を読み込めませんでした',error));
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
  let marks, spectators, ghost;
  const boat = createChaseBoat(boatModel);
  const driver=crewStyle?.dressHelmsman(boatModel);
  facility.add(boat.group);
  const recover = recoveryScene(facility);
  enableReflection(boat.group);
  boat.update(null, 0, 0);
  const cameraRig = createFlightCamera({
    canvas: renderer.domElement, facility, modelBase, aircraft: ryukai, boat, reduceMotion, waterContact: () => trials?.cameraAtWater,
    replaying: () => document.body.dataset.stage==='replay',
    groundAt: (x, z) => landscape?.ceiling.at(x, z) ?? 0,
    preparing: () => !byId('flight-settings').hidden, visibleTrackFraction: () => trackViewportFraction(host), onViewChange: showCameraMode,
  });
  bindViewerControls(host, renderer, cameraRig, () => workshop?.invalidate());
  const { camera, view, setView, startLandingCamera, moveCamera } = cameraRig;
  const listenerRight = new THREE.Vector3();
  const motorPosition = new THREE.Vector3(), wheelPosition = new THREE.Vector3();
  let lastFrame = -Infinity, sceneTime = 0, lastImpactRun, impactCues;
  const sceneStart = flightClock.now();
  const impactDirection = new THREE.Vector3(), impactPoint = new THREE.Vector3();
  const deckRefresh = deckPasses();
  const refreshPasses = compact && parkedPasses(camera);
  const lensPass = createFlightLens(renderer, compact);
  let lastMirror = -Infinity, mirrorView;
  const mirrorFacing = new THREE.Quaternion();
  function renderScene(...args) {
    gpu.begin();
    try { lensPass(...args); } finally { gpu.end(); }
  }
  const sectionPlane = [new THREE.Plane(new THREE.Vector3(0,-1,0),6.35)];
  function renderWorkshop(lens,room,cutaway) {
    const saved=renderer.clippingPlanes;
    if(cutaway) renderer.clippingPlanes=sectionPlane;
    try { renderScene(room,lens,lastFrame,false,0); }
    finally { renderer.clippingPlanes=saved; }
  }
  function draw(exposure = 0, canopy, closeup = false) {
    const parked = document.body.dataset.stage === 'setup' && graphicsState === 'ready';
    const refresh = refreshPasses ? refreshPasses(lastFrame, parked ? current : null, document.body.dataset.period, landscape) : true;
    const deck = deckRefresh(lastFrame,closeup);
    if (compact) renderer.shadowMap.autoUpdate = deck?.shadows ?? refresh;
    const cut = mirrorView!==view() || Math.abs(camera.quaternion.dot(mirrorFacing)) < .999;
    const mirror = cut || (deck?.mirror ?? (refresh && lastFrame-lastMirror>=quality.mirrorInterval));
    if (mirror) {
      lastMirror=lastFrame;
      mirrorFacing.copy(camera.quaternion);
      mirrorView=view();
    }
    lake.refreshReflection(mirror);
    const speed = current.display.sample?.groundSpeed ?? 0;
    const travel = view() === 'pilot' && !reduceMotion.matches ? speed * Math.min(.018, exposure) : 0;
    renderScene(scene, camera, lastFrame, document.body.dataset.period === 'night', travel, canopy);
    if (!closeup) landscape?.streamTown?.(camera, lastFrame);
    if (landscape && !host.dataset.ready && !renderer.getContext().isContextLost()) host.dataset.ready = 'true';
  }
  const cockpitView = document.querySelector('[data-view="pilot"]');
  const divisionMenu = byId('division-menu');
  const monitor=new URLSearchParams(location.search).has('perf')
    ? frameMonitor(row=>console.info('[frame]',row.stage,JSON.stringify({...row,dpr:renderer.getPixelRatio()}))) : null;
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
    // Keep the action on display cadence. Don't spend a second frame on an
    // idle/pause view. The fixed-step flight integrator still owns simulation time.
    const idle = (trials.idleView || (compact && document.body.dataset.stage === 'setup' && !host.matches(':active'))) && !workshop?.open;
    if (portraitNotice.open || timestamp - lastFrame < (idle ? 30 : 14.5)) return;
    monitor?.(document.hidden || flightClock.paused && !workshop?.open ? null :
      workshop?.open ? 'design' : document.body.dataset.stage,timestamp);
    const gpuMs = gpu.read();
    if (host.clientWidth && host.clientHeight) {
      quality = resolution(idle ? 0 : timestamp-lastFrame, host.clientWidth,host.clientHeight,gpuMs);
      camera.userData.lodScale=quality.lodScale;
      if (quality.ratio !== renderer.getPixelRatio()) {
        renderer.setPixelRatio(quality.ratio);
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
    const { sample, instruments } = current.display;
    const route = trials.boatRoute(now);
    recover(current,modelBase,camera,route.recovery,route.celebrate);
    if (workshop && (workshop.open || document.body.dataset.stage === 'setup')) {
      crewStyle?.setRain(false);
      sound.update(trials.soundPhase,sample,instruments,view(),Infinity,0,0,0,false);
      renderer.shadowMap.autoUpdate = true;
      // Warm the first frame, then leave the covered hangar idle while
      // the lightweight discipline illustrations are on screen.
      if (divisionMenu.hidden || workshop.open || !host.dataset.ready) workshop.draw(current,renderWorkshop);
      if (landscape && !host.dataset.ready) host.dataset.ready='true';
      return;
    }
    workshop?.invalidate();
    const exposure = .5 * frameSeconds * trials.motionRate;
    const visualTime = reduceMotion.matches ? 0 : trials.waveTime();
    // Bake the single opponent mesh before launch, away from the timing line.
    if (trials.hasGhost && ghost?.aircraft !== current.model) {
      if (ghost) {
        ghost.mesh.removeFromParent();
        ghost.mesh.geometry.dispose();
        ghost.mesh.material.dispose();
      }
      ghost = createTrialGhost(current.model);
      ghost.aircraft = current.model;
      facility.add(ghost.mesh);
    }
    ghost?.update(sample, trials.gliding ? sample.ghost : null, view() !== 'pilot');
    const shot = trials.crewShot;
    const deckShot = shot && !shot.wing;
    const weatherMode = trials.weather;
    const weather = WEATHER[weatherMode];
    if (trials.showCourse) spectators??=courseFleet(facility);
    if (spectators) spectators.visible=trials.showCourse;
    festival.visible=!weather.rain && weather.period!=='night';
    festival.position.x=24*Math.sin(visualTime*.031);
    sails.visible=festival.visible;
    marshal.visible=weather.period!=='night';
    marshal.userData.patrol(visualTime);
    // Match the replay clock. Distant paddles need no per-refresh uploads.
    const tick=Math.floor(visualTime*(phone?24:36));
    if(life && !deckShot && (tick!==lakeTick || lifeWeather!==weather)){
      life.userData.update(visualTime,weather);
      lifeWeather=weather;
      lakeTick=tick;
    }
    sails.position.x=52*Math.sin(visualTime*.019);
    const windTime = sample?.windTime ?? sample?.t ?? 0;
    const offset = sample?.gustOffset ?? 0;
    const fluctuation = !weather.field && weather.gustSpeed ? windAt(weatherMode, 150, windTime).headwind - weather.lakeWindSpeed : 0;
    const angle = Math.atan2(weather.field?.cross ?? weather.crosswind ?? 0, weather.field?.head ?? weather.headwind ?? 1);
    // Reduced motion freezes decorative ripples, but the physical contact plane still follows the sample.
    const waveClock = reduceMotion.matches ? windTime : trials.surfaceTime(windTime);
    marks?.update(trials.ringLeg, waveClock, reduceMotion.matches, trials.courseId, weatherMode, offset);
    crewStyle?.setRain(weather.rain);
    if (trials.transportTime != null) sound.update(trials.soundPhase,sample,instruments,view(),Infinity,0,0,0,weather.rain);
    club?.(weatherMode,waveClock,offset,visualTime);
    flag.update(weatherMode, offset, waveClock, visualTime);
    if (trials.transportTime != null) {
      const night = weather.period === 'night';
      const render = (lens, focus) => {
        lens.updateWorldMatrix(true,false);
        focus.getWorldPosition(wheelPosition);
        setNight(night,landscape,wheelPosition,weather.rain,weather.period);
        lake.update(lens,wheelPosition,{ visualTime,waveClock,weather,fluctuation,angle,offset,age:-1,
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
      reduceMotion.matches ? undefined : weatherMode, offset, route.recovery);
    if (trials.showCourse) spectators.update(sample,visualTime,weather.period==='night',boat.waves,waveClock,weatherMode,offset);
    lake.setWake(boat.wakeOrigin, THREE.MathUtils.smoothstep(boatSpeed, 0.4, 6));
    const cues = trials.gliding ? glideCues(sample) : null;
    const wash = trials.cockpitWash;
    const departure = trials.soundPhase==='run' || trials.gliding ? departureCues(sample) : null;
    cameraRig.update(cues, wash, impactCues, trials.waterShot, trials.approach, trials.gateShot, departure, sample?.ghost);
    current.crew.idle?.(!reduceMotion.matches && !shot && document.body.dataset.stage==='align' ? visualTime : null);
    crewStyle?.watchCourse(current.pilot,driver,visualTime,sample?.bank ?? 0,shot?.wing);
    const restoreCrew = cameraRig.showCrew(current.crew, shot);
    if(marks?.group.visible)marks.project(camera,byId('course-pins'),trials.ringLeg,view()==='pilot');
    current.model.userData.exposeRotor?.(camera, sample?.rpm, exposure);
    const range = camera.position.distanceTo(boat.engineOrigin.getWorldPosition(motorPosition));
    listenerRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const boatSide = motorPosition.sub(camera.position).dot(listenerRight) / Math.max(range, .01);
    sound.update(trials.soundPhase, sample, instruments, view(), range, boatSpeed,
      camera.position.distanceTo(modelBase.getWorldPosition(wheelPosition)), boatSide, weather.rain, cues, departure);
    const period = weather.period ?? 'day';
    if (document.body.dataset.period !== period) document.body.dataset.period = period;
    setNight(period === 'night', landscape, wheelPosition,weather.rain,weather.period);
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
    lake.update(camera, wheelPosition, {
      flight: !reduceMotion.matches && cues ? sample : null,
      courseWind: trials.inGlideCourse || sample?.rampTravel != null, visualTime, waveClock, weather, fluctuation, angle, offset, age, splashes: sample?.splashes,
      platformYaw: facility.rotation.y, heading: sample?.heading ?? 0,
      semiSpan: cues ? (current.model.userData.wingSpan??25.1)*.5*Math.cos(sample.bank??0) : 0,
      skim: reduceMotion.matches ? 0 : cues?.skim ?? 0,
    });
    const clearCanopy = view()==='pilot' && !restoreCrew && current.model.userData.showCanopyFrame;
    if (clearCanopy) clearCanopy(false);
    draw(exposure,canopyFrame(weather,view(),restoreCrew,visualTime,sample,current.display.face,
      wash == null ? null : { ...impactCues, progress:wash }, cues), Boolean(restoreCrew && deckShot));
    if (clearCanopy) clearCanopy(true);
    restoreCrew?.();
  }

  const setNight = createDaylight({ scene, skyLight: ambient, directLight: sun, platform, lake });
  const firstLand = createShoreline(shoreRings, facility.rotation.y);
  const describe = text => renderer.domElement.setAttribute('aria-description', text);
  const fleet = new Map();
  workshop = setupWorkshop(syncPause,facility,crewModel,host);
  async function loadAircraft(id, design) {
    let model = ryukai;
    if (workshop && id === 'custom') {
      design ??= workshop.design;
      model = workshop.aircraft(design);
    } else if (id === 'qx25') {
      const [builder, template] = await Promise.all([import('./rendering/aircraft/qx25-model.js'), loadAircraftTemplate(id)]);
      model = builder.createQx25Aircraft(template);
    } else if (isPowered(id)) {
      const [builder, template, variant, courseMarks] = await Promise.all([
        import('./rendering/aircraft/ren-model.js'), loadAircraftTemplate('ren'),
        id === 'nagoya' && import('./rendering/aircraft/nagoya.js'),
        !marks && loadVenueModel('trial-marks'),
      ]);
      model = builder.createRenAircraft(template, id);
      if (variant) variant.fitNagoya(model);
      if (!marks) {
        marks = createTrialBuoys(courseMarks);
        enableReflection(marks.group);
        facility.add(marks.group);
      }
    }
    const previous = fleet.get(id);
    if (!previous) {
      finishPilot(model);
      crewStyle?.dressPilot(model,id);
    }
    const crew = previous?.crew ?? createLaunchCrew(crewModel, id === 'custom' ? 'ryukai' : id, crewStyle && (members => crewStyle.dressTeam(members,id)));
    enableReflection(model);
    enableReflection(crew.group);
    const hull = modelHull(model);
    const session = new FlightSession(hull, selectedWeather(), drawWindOffset, firstLand, id, platform.userData.contact(hull), { design });
    const display = previous?.display ?? createCockpitDisplay(model, { aircraftId: id, currentDesign: () => current.design, northInCourse: facility.rotation.y, shoreRings, describe,
      weather: () => trials?.weather ?? selectedWeather(), courseSelected: () => trials?.selectedCourse });
    const aircraftPose = createAircraftPose({ modelBase, aircraft: model, crew, view, moveCamera, display });
    return { model, crew, session, display, aircraftPose, design, pilot:model.getObjectByName('sport-head') };
  }
  // Spread first-use cloning and hull creation across idle frames. If
  // the browser gives no idle budget the renderers can still prepare on demand.
  function warmLanding(entry) {
    const jobs = [()=>cameraRig.prepareCrew(entry.crew),()=>recover.prepareBoat(entry.crew),()=>recover.prepare(entry)];
    function next() {
      if (current !== entry || !jobs.length) return;
      jobs.shift()();
      if (jobs.length) schedule();
    }
    function schedule() {
      if (window.requestIdleCallback) window.requestIdleCallback(next,{timeout:1200});
      else setTimeout(next,100);
    }
    schedule();
  }
  async function selectAircraft(id, design) {
    if (design || !fleet.has(id)) fleet.set(id, await loadAircraft(id, design));
    const entry = fleet.get(id);
    if (current !== entry) {
      current?.model.removeFromParent();
      current?.crew.group.removeFromParent();
      current = entry;
      sound.selectAircraft(id);
      modelBase.add(current.model);
      facility.add(current.crew.group);
      cameraRig.setAircraft(current.model);
      crewStyle?.warmCrew(id);
      if (compact) warmLanding(entry);
    }
    current.display.invalidate();
    return current;
  }
  trials = setupTrials({
    createGlideCourse() {
      const course = setupGlideCourse(courseMarkers);
      facility.add(course.group);
      return course;
    },
    ...await selectAircraft(previewGhost ? 'ren' : 'ryukai'), selectAircraft, setLaunchState, workshop, setView, view, startLandingCamera,
    crewAnswer: (side, time) => current.crew.answer(side, time),
    crewTime: time => current.crew.update(current.session.launch, time, (side, contact) => sound.step(side, contact, view())),
    playSplash(sample) {
      const {strikeSpeed,side} = waterImpact(sample);
      impactCues = splashCues(strikeSpeed,sample.groundSpeed ?? sample.speed ?? 0,side);
      sound.splash(impactCues);
    },
    makeDistanceMarks: (...args) => distanceCourse(facility, ...args, lake),
    makeTrail: (run, color) => createFlightTrail(run, color, facility),
    sceneSeconds: () => sceneTime, flightClock,
  });
  renderFrame(performance.now());
  renderer.setAnimationLoop(renderFrame);
  requestAnimationFrame(() => requestAnimationFrame(beginScenery));
  showStep(progress.max);
  byId('startup-message').textContent = '準備完了';
  byId('startup').inert = true;
  document.dispatchEvent(new Event('flight-ready'));
  for (const panel of document.querySelectorAll('.topbar, .workspace')) panel.inert = false;
  function openInitialDesign() {
    if (workshop.hasSharedDesign) workshop.openSharedDesign();
    else if (import.meta.env.DEV && new URLSearchParams(location.search).has('design')) byId('create-glider').click();
  }
  if (portraitNotice.open) portraitNotice.addEventListener('close', openInitialDesign, { once: true });
  else openInitialDesign();
}

start().catch(error => {
  console.error(error);
  byId('startup-message').textContent = '3Dを準備できませんでした';
  byId('startup-progress').hidden = true;
  byId('startup-retry').hidden = false;
});
