import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadAircraftTemplate } from './aircraft/model.js';
import { createRenAircraft } from './aircraft/ren-model.js';
import { bindModalWing } from './aircraft/ren-modal-wing.js';
import { CG_HEIGHT } from '../domain/aircraft-dynamics.js';

export async function createGustView(canvas) {
  const aircraft = createRenAircraft(await loadAircraftTemplate('ren'));
  const flex = bindModalWing(aircraft);
  const scene = new THREE.Scene(), cg = new THREE.Group();
  aircraft.position.y = -CG_HEIGHT;
  cg.add(aircraft);
  const sun = new THREE.DirectionalLight(0xfff3d5, 2.4);
  sun.position.set(4, 7, 3);
  scene.add(cg, sun, new THREE.HemisphereLight(0xe8f5ff, 0xb8d5ed, 1.9));
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const camera = new THREE.OrthographicCamera(-17.5, 17.5, 6, -6, .1, 120);
  camera.position.set(7, 10, 38);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.5, 0);
  controls.minZoom = 1;
  controls.maxZoom = 12;
  controls.zoomToCursor = true;
  controls.update();
  controls.saveState();
  const draw = () => renderer.render(scene, camera);
  controls.addEventListener('change', draw);
  const observer = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.top = camera.right * height / width;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    draw();
  });
  observer.observe(canvas);
  return {
    reset: () => controls.reset(),
    pose(s, offset, scale) {
      aircraft.userData.poseMechanisms(s);
      flex(s, offset, scale);
      cg.rotation.set(s.pitch * scale, -s.heading * scale, -s.bank * scale, 'YXZ');
      draw();
    },
  };
}
