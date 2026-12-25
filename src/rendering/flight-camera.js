import { clearAirframe } from './camera-clearance.js';
import { BASE_DESIGN, CG_HEIGHT } from '../domain/flight.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const blendSeconds = 1.6;
export const pilotFov = 76;
// In the Fujikawa cockpit film the far runway sits about 40% down the frame.
export const runwayGazeDepression = THREE.MathUtils.degToRad(8);

// The local eye point is animated by the model. Read its world transform
// once so the position, line of sight and horizon use the same pose.
export function placePilotCamera(camera, target, world, eye, depression) {
  camera.position.copy(eye).applyMatrix4(world);
  target.copy(eye);
  target.z -= 11.14;
  target.y -= (eye.z - target.z) * Math.tan(depression);
  target.applyMatrix4(world);
  camera.up.set(0, 1, 0).transformDirection(world);
}

export function createFlightCamera({
  canvas, facility, modelBase, aircraft, boat, groundAt = () => 0, waterContact = () => false, preparing = () => true, visibleTrackFraction, reduceMotion, onViewChange,
}) {
  const camera = new THREE.PerspectiveCamera(38, 1, 0.18, 56000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 2.8;
  controls.maxTargetRadius = 45;
  controls.maxDistance = 4800;
  controls.zoomSpeed = 0.9;
  controls.panSpeed = 0.7;

  const attachedViews = new Map([['pilot', followPilot], ['boat', followBoat], ['car', followCar]]);
  let mode = 'aircraft', hasView = false, transition = null;
  let portraitPanel;
  let framingSpan = BASE_DESIGN.span, runwayOverview = false, pilotEye, displayMount;
  function setAircraft(model) {
    pilotEye = model.getObjectByName('pilot-eye');
    displayMount = model.getObjectByName('cockpit-display-mount');
    const glass = displayMount?.getObjectByName('cockpit-screen')?.geometry;
    if (glass && !glass.boundingBox) glass.computeBoundingBox();
    portraitPanel = glass && glass.boundingBox.max.y > glass.boundingBox.max.x;
    const span = model.userData.wingSpan ?? BASE_DESIGN.span;
    if (hasView && mode === 'aircraft' && span !== framingSpan) zoom(span / framingSpan);
    framingSpan = span;
  }
  setAircraft(aircraft);
  const eye = new THREE.Vector3(), focus = new THREE.Vector3(), panelBottom = new THREE.Vector3();
  const horizonUp = new THREE.Vector3(0, 1, 0);
  const world = (x, y, z) => facility.localToWorld(new THREE.Vector3(x, y, z));
  let attachedZoom = 1, baseLens = pilotFov;
  let viewportAspect = camera.aspect, carCameraMount;

  // Fit both wingtips in the unobstructed part of the setup screen.
  let orbitScale = 1;
  function overviewScale() {
    const room = preparing() ? Math.max(.35, visibleTrackFraction()) : 1;
    return Math.max(1, (preparing() ? 1.2 : 1.38) / (viewportAspect * room));
  }

  function attachedFov(degrees) {
    const telephoto = mode === 'car' || (mode === 'boat' && waterContact());
    return THREE.MathUtils.clamp(degrees, telephoto ? 5 : 25, 96);
  }

  function setAttachedLens(degrees) {
    baseLens = degrees;
    const fov = attachedFov(baseLens * attachedZoom);
    if (transition) transition.destinationFov = fov;
    else if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  function followPilot() {
    // Keep the lens just ahead of the face and move it with the prone pilot.
    modelBase.worldToLocal(pilotEye.getWorldPosition(eye));
    const shortLandscape = canvas.clientHeight > 0 && canvas.clientHeight <= 500 && camera.aspect > 1;
    const narrowPortrait = camera.aspect <= 1 && canvas.clientWidth <= 600;
    setAttachedLens(shortLandscape ? (portraitPanel ? 49 : 56) : pilotFov);
    let gazeDepression = runwayOverview ? runwayGazeDepression : 0;
    if (shortLandscape || narrowPortrait) {
      // Keep the lower edge of the physical LCD above touch controls and credits.
      // Only the gaze follows the panel. Its size still changes with eye distance.
      modelBase.worldToLocal(displayMount.localToWorld(panelBottom.set(0, -.042, 0)));
      const angleToPanel = Math.atan2(eye.y - panelBottom.y, eye.z - panelBottom.z);
      const screenLimit = shortLandscape ? (portraitPanel ? .65 : .78) : .44;
      const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
      gazeDepression = Math.max(gazeDepression, angleToPanel - Math.atan(screenLimit * Math.tan(halfFov)));
    }
    placePilotCamera(camera, controls.target, modelBase.matrixWorld, eye, gazeDepression);
  }

  function followCar() {
    carCameraMount.getWorldPosition(camera.position);
    // Keep the horizon and dashboard steady. The lens turns with the vehicle.
    controls.target.copy(carCameraMount.localToWorld(focus.set(0, -.55, -24)));
    setAttachedLens(THREE.MathUtils.lerp(75, 54, THREE.MathUtils.smoothstep(camera.aspect, .55, 1.5)));
  }

  function followBoat() {
    boat.eye.getWorldPosition(camera.position);
    // Clear the helmsman's cap when turning broadside to the aircraft.
    camera.position.y = Math.max(camera.position.y, 1.60);
    controls.target.copy(modelBase.localToWorld(focus.set(0, CG_HEIGHT, 0)));
    if (waterContact()) {
      // Frame the waterline and exposed wing from above the rail/helmsman,
      // even when the flooded fuselage's CG is well below the surface.
      camera.position.y = Math.max(camera.position.y, 1.85);
      controls.target.y = Math.max(.45, controls.target.y);
      const distance = camera.position.distanceTo(controls.target);
      const subjectWidth = framingSpan / .60;
      const fit = 2 * Math.atan(subjectWidth / (2 * Math.max(1, distance) * camera.aspect));
      setAttachedLens(THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(fit), 5, 88));
      controls.target.y -= distance * Math.tan(THREE.MathUtils.degToRad(baseLens / 2)) * .18;
      return;
    }
    // Leave the glider above centre, with some of the gunwale and water in the foreground.
    const range = Math.hypot(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
    // Hold the horizon through small height changes while keeping a climbing glider in shot.
    const aboveEye = controls.target.y - camera.position.y;
    const deadband = Math.min(1.8, range * .075);
    controls.target.y = camera.position.y - range * .065 +
      Math.sign(aboveEye) * Math.max(0, Math.abs(aboveEye) - deadband);
    // Widen the shot while alongside; a longer lens keeps a distant launch legible.
    const landscape = THREE.MathUtils.smoothstep(camera.aspect, 0.55, 1.3);
    const closeLens = THREE.MathUtils.lerp(73, 59, landscape);
    const distantLens = THREE.MathUtils.lerp(47, 38, landscape);
    setAttachedLens(THREE.MathUtils.lerp(closeLens, distantLens, THREE.MathUtils.smoothstep(range, 35, 100)));
  }

  function captureView() {
    return {
      eye: camera.position.clone(), focus: controls.target.clone(), rotation: camera.quaternion.clone(),
      fov: camera.fov,
    };
  }

  function blendView() {
    if (!transition) return;
    const { from, start, destinationFov } = transition;
    const progress = THREE.MathUtils.smoothstep((performance.now() - start) / 1000, 0, blendSeconds);
    // Lift over the launch structure when travelling between deck and boat.
    const rise = THREE.MathUtils.clamp(from.eye.distanceTo(camera.position) * .12, 1.4, 8);
    camera.position.lerp(from.eye, 1 - progress);
    camera.position.y += Math.sin(Math.PI * progress) * rise;
    if (mode === 'boat' && waterContact()) {
      camera.position.y = Math.max(.65, camera.position.y);
      camera.lookAt(controls.target);
    }
    camera.quaternion.slerp(from.rotation, 1 - progress);
    controls.target.lerp(from.focus, 1 - progress);
    camera.fov = THREE.MathUtils.lerp(from.fov, destinationFov, progress);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (progress === 1) transition = null;
  }

  const localEye = new THREE.Vector3(), centre = new THREE.Vector3();
  function protectOrbit() {
    const eye = camera.position;
    const originalHeight = eye.y;
    localEye.copy(eye);
    modelBase.worldToLocal(localEye);
    clearAirframe(localEye, framingSpan);
    modelBase.localToWorld(localEye);
    if (localEye.y > eye.y + .001) eye.copy(localEye);
    const terrain = runwayOverview ? 0 : groundAt(eye.x, eye.z);
    eye.y = Math.max(eye.y, terrain + 1.2);
    if (eye.y !== originalHeight) {
      camera.lookAt(controls.target);
      camera.updateMatrixWorld();
    }
  }
  function update() {
    if (mode === 'pilot' && waterContact()) return startLandingCamera();
    const follow = attachedViews.get(mode);
    if (follow || transition?.orbit) {
      if (mode !== 'pilot') camera.up.copy(horizonUp);
      if (follow) follow();
      else {
        // Rebuild the destination before blending the outgoing boat view.
        camera.position.copy(transition.orbit.eye);
        controls.target.copy(transition.orbit.focus);
      }
      camera.lookAt(controls.target);
      camera.updateMatrixWorld();
    } else {
      controls.cursor.copy(modelBase.getWorldPosition(centre));
      controls.update();
      protectOrbit();
    }
    blendView();
  }

  function setView(nextMode, finishShot = false) {
    // Never pass through a wing or the pilot during the cut at impact.
    if (waterContact() && nextMode === 'pilot') nextMode = 'aircraft';
    const changingBoat = !waterContact() && hasView && nextMode !== mode && (nextMode === 'boat' || mode === 'boat');
    const from = changingBoat && !reduceMotion.matches ? captureView() : null;
    transition = null;
    hasView = true;
    mode = nextMode;
    const attached = attachedViews.has(mode);
    controls.enabled = !attached;
    attachedZoom = 1;
    const wideRunway = runwayOverview && mode === 'aircraft' && viewportAspect < .85 && preparing();
    camera.fov = mode === 'pilot' ? pilotFov : wideRunway ? 86 : 38;
    camera.near = mode === 'pilot' || mode === 'car' ? 0.02 : 0.18;
    camera.updateProjectionMatrix();
    if (!attached) {
      camera.up.set(0, 1, 0);
      const { x, y, z } = modelBase.position;
      if (finishShot) {
        // Frame the full span above the record board, from the lake looking
        // back at the pilot and the shore. The camera follows the run-out.
        const distance = framingSpan * Math.max(1.1,1.68 / viewportAspect);
        const offset = viewportAspect > 1.9 ? .12 : .075;
        controls.target.copy(world(x,y-offset*distance,z));
        camera.position.copy(world(x-.54*distance,y+.22*distance,z-.84*distance));
      } else if (waterContact()) {
        // A level three-quarter shot from the lake side. Stay clear of the
        // platform even on short flights, with room below for the result.
        orbitScale = overviewScale();
        const distance = framingSpan * Math.max(.94, 1.89 / viewportAspect);
        controls.target.copy(world(x, -.048 * distance, z));
        camera.position.copy(world(x+.61*distance, 2.2+.18*distance, z-.79*distance));
      } else if (runwayOverview) {
        // Look north over the departure crew, with the complete span and the
        // support car in the part of the viewport left open by flight setup.
        // During starts and catches, look across the boom so both handlers show.
        const room = Math.max(.35, visibleTrackFraction());
        const distance = 43 / (2 * Math.tan(camera.fov * Math.PI / 360) * camera.aspect * room);
        const side = preparing() ? -.26 : -.32, rise = preparing() ? .11 : .19;
        controls.target.copy(world(x, y + .9, z));
        camera.position.copy(world(x + side * distance, y + .9 + rise * distance, z + distance));
      } else {
        orbitScale = overviewScale();
        const ratio = orbitScale * framingSpan / BASE_DESIGN.span;
        controls.target.copy(world(x + 1.4, y + 1.15, z - 0.2));
        // Keep the first hoop inside the uncovered part of the screen.
        const wideWing = framingSpan > 30 && preparing();
        const lateral = wideWing ? viewportAspect < .85 ? 9 : 15 : 20;
        camera.position.copy(world(x + lateral * ratio, y + 1.15 + (wideWing ? 6.8 : 4.15) * ratio,
          z + Math.sqrt(1212.25 - lateral*lateral) * ratio));
      }
    }
    update();
    if (from) {
      transition = { from, start: performance.now(), destinationFov: camera.fov, orbit: attached ? null : captureView() };
      blendView();
    }
    onViewChange(mode, attached);
  }

  function startLandingCamera() {
    if (mode === 'pilot') setView('aircraft');
    else transition = null;
  }

  function zoom(factor) {
    transition = null;
    if (attachedViews.has(mode)) {
      camera.fov = attachedFov(camera.fov * factor);
      attachedZoom = camera.fov / baseLens;
      camera.updateProjectionMatrix();
      return;
    }
    const offset = camera.position.clone().sub(controls.target);
    offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance));
    camera.position.copy(controls.target).add(offset);
    controls.update();
  }

  function setAspect(aspect) {
    viewportAspect = aspect;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    if (!hasView || mode !== 'aircraft') return;
    if (runwayOverview) return setView('aircraft');
    const previousScale = orbitScale;
    orbitScale = overviewScale();
    const factor = orbitScale / previousScale;
    if (factor === 1) return;
    // Fit the wing span after rotation while retaining the user's orbit and zoom.
    if (transition?.orbit) {
      const { eye, focus } = transition.orbit;
      eye.sub(focus).multiplyScalar(factor).add(focus);
    } else zoom(factor);
  }

  function moveCamera(delta) {
    const offset = waterContact() ? localEye.set(delta.x,0,delta.z) : delta;
    camera.position.add(offset);
    controls.target.add(offset);
    if (transition?.orbit) {
      transition.orbit.eye.add(offset);
      transition.orbit.focus.add(offset);
    }
  }

  function setSite(site) {
    facility = site.facility;
    modelBase = site.modelBase;
    camera.far = site.far ?? 56000;
    runwayOverview = Boolean(site.runwayOverview);
    carCameraMount = site.supportCar?.getObjectByName('chase-car-camera');
    setAircraft(site.aircraft);
    setView('aircraft');
  }

  return { camera, setSite, setAircraft, view: () => mode, setView, setAspect, update, zoom, startLandingCamera, moveCamera };
}
