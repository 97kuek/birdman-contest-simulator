import { pickupPoint } from './recovery.js';
import { clearAirframe } from './camera-clearance.js';
import { crewCamera } from './crew-camera.js';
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
  canvas, facility, modelBase, aircraft, boat, groundAt = () => 0, waterContact = () => false, replaying = () => false, preparing = () => true, visibleTrackFraction, reduceMotion, onViewChange,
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
  const cutaway = crewCamera(camera, controls, reduceMotion);

  const attachedViews = new Map([['pilot', followPilot], ['boat', followBoat], ['car', followCar]]);
  let mode = 'aircraft', hasView = false, transition = null;
  let replayPass;
  const replayFocus = new THREE.Vector3(), opponent = new THREE.Vector3();
  let portraitPanel, framingPickup=false, entryBearing;
  // Hand the orbit back permanently if the player reaches for it.
  const releaseShot = () => { entryBearing = replayPass = undefined; };
  controls.addEventListener('start',releaseShot);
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
  const eye = new THREE.Vector3(), focus = new THREE.Vector3(), panelBottom = new THREE.Vector3(), panelTop = new THREE.Vector3();
  const horizonUp = new THREE.Vector3(0, 1, 0);
  const world = (x, y, z) => facility.localToWorld(new THREE.Vector3(x, y, z));
  let defaultRange = 0;
  let attachedZoom = 1, baseLens = pilotFov;
  let viewportAspect = camera.aspect, carCameraMount;

  // Fit both wingtips in the unobstructed part of the setup screen.
  let orbitScale = 1;
  function overviewScale() {
    const room = preparing() ? Math.max(.35, visibleTrackFraction()) : 1;
    // Keep the replay close enough to see pitch changes on portrait displays.
    const framing = preparing() ? 1.2 : replaying() ? 1.11 : 1.38;
    return Math.max(1, framing / (viewportAspect * room));
  }

  function attachedFov(degrees) {
    const telephoto = mode === 'car' || (mode === 'boat' && waterContact());
    return THREE.MathUtils.clamp(degrees, telephoto ? 5 : 25, mode === 'pilot' && camera.aspect < 1 ? 137 : 96);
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

  function followPilot(cues, approach = 0, departure = null) {
    // Keep the lens just ahead of the face and move it with the prone pilot.
    modelBase.worldToLocal(pilotEye.getWorldPosition(eye));
    // Fit the LCD to the same eye height that will be used for this frame.
    const moving = cues && !reduceMotion.matches && !runwayOverview;
    const rush = reduceMotion.matches || runwayOverview ? null : departure;
    if (moving) eye.y += cues.heave;
    if (rush) eye.y += rush.heave;
    // Look past the propeller mast. Tall phones have less room to
    // lean around it before the near side of the GPS leaves the frame.
    if (portraitPanel && !runwayOverview) eye.x += .021 * THREE.MathUtils.smoothstep(camera.aspect,.382,.457);
    const shortLandscape = canvas.clientHeight > 0 && canvas.clientHeight <= 500 && camera.aspect > 1;
    const narrowPortrait = camera.aspect <= 1 && canvas.clientWidth <= 600;
    // Fit the visor at the actual eye distance. Shifting forward to lower
    // the nose can reduce this distance by a third. Include the closer
    // bottom corners of the inclined housing as well as the glass.
    let fitted = pilotFov;
    if (narrowPortrait && displayMount && !portraitPanel) {
      modelBase.worldToLocal(displayMount.localToWorld(panelTop.set(.089,.052,.013)));
      modelBase.worldToLocal(displayMount.localToWorld(panelBottom.set(-.089,-.052,.013)));
      const halfWidth = Math.max(Math.abs(panelTop.x-eye.x), Math.abs(panelBottom.x-eye.x));
      const depth = eye.z - Math.max(panelTop.z, panelBottom.z);
      fitted = Math.max(pilotFov, THREE.MathUtils.radToDeg(2*Math.atan2(halfWidth, .83*camera.aspect*depth)));
    }
    if (moving && narrowPortrait && !portraitPanel) fitted += 8 * approach;
    // Fit to the resting eye depth first, or compensating for the small
    // backwards shift would zoom in on narrow screens at the first shove.
    if (rush) eye.z += rush.lag;
    const flare = rush ? 10*rush.wide+3*rush.drive : 0;
    setAttachedLens((shortLandscape ? (portraitPanel ? 49 : 56) : fitted) + flare);
    let gazeDepression = runwayOverview ? runwayGazeDepression : 0;
    if (displayMount && (shortLandscape || narrowPortrait || !portraitPanel)) {
      // Keep the lower edge of the physical LCD above touch controls and credits.
      // Only the gaze follows the panel. Its size still changes with eye distance.
      modelBase.worldToLocal(displayMount.localToWorld(panelBottom.set(0, portraitPanel ? -.09 : -.052, 0)));
      const angleToPanel = Math.atan2(eye.y - panelBottom.y, eye.z - panelBottom.z);
      const screenLimit = shortLandscape ? (portraitPanel ? .65 : .76) : narrowPortrait ? .49 : .72;
      const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
      gazeDepression = Math.max(gazeDepression, angleToPanel - Math.atan(screenLimit * Math.tan(halfFov)));
    }
    placePilotCamera(camera, controls.target, modelBase.matrixWorld, eye, gazeDepression + (rush?.dip ?? 0));
    if (moving) {
      focus.set(1,0,0).transformDirection(modelBase.matrixWorld);
      controls.target.addScaledVector(focus,11.14*cues.yaw).addScaledVector(camera.up,11.14*cues.pitch);
      camera.up.addScaledVector(focus,cues.roll).normalize();
    }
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
  function followEntry(progress) {
    // Low three-quarter view looking back towards shore, on the wet
    // wing's side. Track the floating fuselage, never its changing roll.
    const k = THREE.MathUtils.smoothstep(progress,0,1);
    // Start on the hull while the spray is airborne. Ease the lens out
    // to the tips, without flying the camera tens of metres through the boat.
    const wide = framingSpan*Math.max(1.08,1.71/viewportAspect);
    const tight = Math.max(9,framingSpan*.47);
    const distance = tight*(wide/tight)**k;
    const radius = wide*(.83+.17*k);
    const angle = entryBearing.track + entryBearing.side*(.62+.15*k);
    const {x,z} = modelBase.position;
    const height = 1.25+radius*(.035+.119*k);
    camera.fov = 2*THREE.MathUtils.radToDeg(Math.atan(Math.tan(19*Math.PI/180)*distance/radius));
    camera.updateProjectionMatrix();
    camera.position.set(x+radius*Math.sin(angle),height,z-radius*Math.cos(angle));
    facility.localToWorld(camera.position);
    controls.target.set(x,.58+.13*k,z);
    facility.localToWorld(controls.target);
    controls.cursor.copy(controls.target);
    camera.up.copy(horizonUp);
    camera.lookAt(controls.target);
    protectOrbit();
    camera.updateMatrixWorld();
  }

  function update(cues, wash, impact, waterShot, approach = 0, gateShot, departure = null, ghost = null) {
    if (entryBearing != null && waterShot != null && !reduceMotion.matches) return followEntry(waterShot);
    if (mode === 'pilot' && waterContact()) return startLandingCamera();
    const follow = attachedViews.get(mode);
    if (follow || transition?.orbit) {
      if (mode !== 'pilot') camera.up.copy(horizonUp);
      if (follow) follow(cues, approach, departure);
      else {
        // Rebuild the destination before blending the outgoing boat view.
        camera.position.copy(transition.orbit.eye);
        controls.target.copy(transition.orbit.focus);
      }
      if (mode==='pilot' && wash!=null && impact && !reduceMotion.matches) {
        // An inertial nod into the harness, then a damped rebound.
        const nod = Math.sin(wash*7.6)*Math.exp(-wash*3.1)*impact.power;
        controls.target.addScaledVector(camera.up,-.91*nod);
        camera.position.y=Math.max(.095,camera.position.y-.022*nod);
      }
      camera.lookAt(controls.target);
      camera.updateMatrixWorld();
    } else {
      controls.cursor.copy(modelBase.getWorldPosition(centre));
      // A low, wing-level pass on replay. Rebuild it from flight time
      // so scrubbing is reversible. Manual orbit and zoom always win.
      if (replayPass && replaying() && cues && !transition) {
        controls.target.copy(centre).add(replayFocus);
        if (gateShot && !reduceMotion.matches) {
          // Follow the wings from behind and ease around to see the exit.
          // Reconstruct the same shot when the timeline is scrubbed.
          const turn = THREE.MathUtils.smoothstep(gateShot.elapsed,-1.5,2.5);
          const angle = .13 - gateShot.yaw + 2.62*turn;
          const distance = Math.max(32,(framingSpan+6)/(.68*camera.aspect));
          camera.position.set(distance*Math.sin(angle),distance*.14,distance*Math.cos(angle));
          camera.position.transformDirection(facility.matrixWorld).multiplyScalar(distance).add(controls.target);
        } else {
          const sweep=reduceMotion.matches ? 0 : THREE.MathUtils.smoothstep(cues.time,2,12);
          const angle=.76*sweep, scale=1-.28*sweep;
          const {x,y,z}=replayPass;
          camera.position.set((x*Math.cos(angle)+z*Math.sin(angle))*scale,
            y*(1-.54*sweep),(z*Math.cos(angle)-x*Math.sin(angle))*scale);
          if (ghost) {
            // Frame both aircraft while racing side by side. A far-off
            // rival must never pull the camera away from the pilot.
            opponent.set(ghost.right,ghost.height,-ghost.forward);
            facility.localToWorld(opponent).sub(centre);
            const gap=opponent.length();
            const weight=1-THREE.MathUtils.smoothstep(gap,46,95);
            controls.target.addScaledVector(opponent,.5*weight);
            const halfAngle = Math.tan(camera.fov*Math.PI/360)*Math.min(1,camera.aspect);
            const fit = (framingSpan+gap)*.58/halfAngle;
            const distance = camera.position.length();
            if (fit>distance) camera.position.setLength(THREE.MathUtils.lerp(distance,fit,weight));
          }
          camera.position.add(controls.target);
        }
      }
      controls.update();
      protectOrbit();
    }
    blendView();
  }

  function setView(nextMode, finishShot = false) {
    releaseShot();
    cutaway.interrupt();
    // Never pass through a wing or the pilot during the cut at impact.
    if (waterContact() && nextMode === 'pilot') nextMode = 'aircraft';
    // Only orbit and boat are outside the airframe. Cut directly to/from
    // the eye point so the lens never travels through the cockpit skin.
    const changingBoat = !waterContact() && hasView && nextMode !== mode &&
      nextMode !== 'pilot' && mode !== 'pilot' && (nextMode === 'boat' || mode === 'boat');
    const from = changingBoat && !reduceMotion.matches ? captureView() : null;
    transition = null;
    hasView = true;
    mode = nextMode;
    framingPickup = false;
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
        const liftFrame = replaying() && canvas.clientHeight>540 ? 2.7*ratio : 0;
        controls.target.copy(world(x + 1.4, y + 1.15 - liftFrame, z - 0.2));
        // Keep the first hoop inside the uncovered part of the screen.
        const wideWing = framingSpan > 30 && preparing();
        const lateral = wideWing ? viewportAspect < .85 ? 9 : 15 : 20;
        camera.position.copy(world(x + lateral * ratio, y + 1.15 + (wideWing ? 6.8 : 4.15) * ratio,
          z + Math.sqrt(1212.25 - lateral*lateral) * ratio));
      }
    }
    update();
    if (!attached) defaultRange = camera.position.distanceTo(controls.target);
    // Capture the aircraft view before the blend restores the outgoing boat view.
    if (mode === 'aircraft' && replaying()) {
      replayPass = camera.position.clone().sub(controls.target);
      replayFocus.copy(controls.target).sub(modelBase.getWorldPosition(centre));
    }
    if (from) {
      transition = { from, start: performance.now(), destinationFov: camera.fov, orbit: attached ? null : captureView() };
      blendView();
    }
    onViewChange(mode, attached);
  }

  function startLandingCamera(recovery = false, contact) {
    releaseShot();
    if (recovery && mode === 'aircraft' && boat?.group) {
      // Reframe during the cut to the team, never while the pilot is flying.
      framingPickup=true;
      camera.fov=38;
      camera.updateProjectionMatrix();
      const {x,z}=pickupPoint(new THREE.Vector3(),modelBase);
      const bearing=Math.atan2(x-modelBase.position.x,z-modelBase.position.z)+.57;
      const distance=Math.max(5.9,3.48/viewportAspect);
      const shift=THREE.MathUtils.clamp((1.35-viewportAspect)*.65,0,.6);
      const cx=x+shift*Math.cos(bearing),cz=z-shift*Math.sin(bearing);
      // Leave the lower half to the board. The pilot's hand and the
      // approaching boat are the focus after the wide water-entry shot.
      controls.target.copy(world(cx,-.077*distance,cz));
      camera.position.copy(world(cx+distance*Math.sin(bearing),.32*distance,cz+distance*Math.cos(bearing)));
      controls.update();
    }
    if (mode === 'pilot') {
      setView('aircraft');
      if (contact && !reduceMotion.matches) {
        const side = Math.abs(contact.contactSide ?? 0)>1 ? Math.sign(contact.contactSide) : 1;
        entryBearing = { track:contact.track ?? 0, side };
      }
    } else transition = null;
  }

  function zoom(factor) {
    releaseShot();
    cutaway.interrupt();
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
    // The rescue is framed in metres around the pilot, independent of span.
    if (!hasView || mode !== 'aircraft' || framingPickup) return;
    if (runwayOverview) return setView('aircraft');
    const previousScale = orbitScale;
    orbitScale = overviewScale();
    const factor = orbitScale / previousScale;
    defaultRange *= factor;
    if (factor === 1) return;
    // A resize should scale the current orbit without releasing the replay shot.
    replayPass?.multiplyScalar(factor);
    const eye = transition?.orbit?.eye ?? camera.position;
    const focus = transition?.orbit?.focus ?? controls.target;
    eye.sub(focus).multiplyScalar(factor).add(focus);
    if (!transition) controls.update();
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

  function magnification() {
    if (attachedViews.has(mode)) return 1/attachedZoom;
    return defaultRange / camera.position.distanceTo(controls.target) || 1;
  }

  return { camera, magnification, setSite, setAircraft, view: () => mode, setView, setAspect, update, zoom, startLandingCamera, moveCamera, prepareCrew: cutaway.prepare, showCrew: cutaway.show };
}
