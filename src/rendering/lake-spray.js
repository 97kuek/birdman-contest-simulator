import * as THREE from 'three';
import { GRAVITY } from '../domain/units.js';
import { windAt } from '../domain/weather.js';

// Visual droplets, not additional forces. Preset directions and analytic
// trajectories make the same frame reproducible after a seek or a camera cut.
export const MAX_WING_RINGS = 6;
const drag = 1.6; // linear air resistance, 1/s
// Representative air sampling height and fraction of horizontal speed
// carried by the droplets. Visual estimates shared by hull and wing hits.
const sprayHeight = .5, carryFraction = .35, speedLimit = 4;
const carry = speed => Math.min(carryFraction, speedLimit / Math.max(1, speed));
const directions = Array.from({ length: 48 }, (_, i) => {
  const angle = i * Math.PI * (3 - Math.sqrt(5)), radius = .32 + (i % 7)*.107;
  return { x: Math.cos(angle)*radius, z: Math.sin(angle)*radius,
    up: .45 + i%9 * .095, size: .006 + i%5 * .003 };
});

export function lakeSpray(compact) {
  const limit = compact ? 72 : 144;
  // Fade droplets before they intersect the cockpit lens. At a distance
  // the velocity-stretched silhouette still reads as a thrown water drop.
  const mist=new THREE.MeshBasicMaterial({color:0xd7f0ee,transparent:true,depthWrite:false});
  mist.onBeforeCompile=shader=>{
    shader.vertexShader='varying float dropDepth;\n'+shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n dropDepth = -(modelViewMatrix * instanceMatrix[3]).z;');
    shader.fragmentShader='varying float dropDepth;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'diffuseColor.a *= 0.78 * smoothstep(0.20, 1.38, dropDepth);\n #include <opaque_fragment>');
  };
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1,8,6),mist,limit);
  mesh.visible = mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const drop = new THREE.Object3D();
  const up = new THREE.Vector3(0,1,0), direction = new THREE.Vector3();
  const rings = Array.from({ length: MAX_WING_RINGS }, () => new THREE.Vector4());
  const origin = new THREE.Vector3(), velocity = new THREE.Vector3();

  const terminal = new THREE.Vector3();
  let entry;
  function burst(t, x, y, z, vx, vz, speed, count, c, s, eventTime) {
    if (t < 0 || t >= 1.6 || mesh.count >= limit) return;
    const travel = -Math.expm1(-drag*t)/drag;
    // Solve dv/dt = drag*(wind-v) + g. Freeze the local wind over a
    // short burst, evaluating it at emission so seeking is deterministic.
    const wind = entry?.weather && windAt(entry.weather, {
      right: x*c - z*s, forward: -x*s - z*c, height: sprayHeight, waveFlow: entry.waveFlow,
      gustOffset: entry.gustOffset, pathLength: entry.pathLength,
    }, entry.startTime + eventTime);
    const cross = wind?.crosswind ?? 0, head = wind?.headwind ?? 0;
    terminal.set(head*s - cross*c, (wind?.updraft ?? 0) - GRAVITY / drag, head*c + cross*s);
    const drift = t - travel, decay = 1 - drag*travel;
    for (let i = 0; i < count && mesh.count < limit; i++) {
      const d = directions[i], rise = speed*d.up*travel + terminal.y*drift;
      if (rise <= 0) continue;
      const ux = vx + speed*d.x, uz = vz + speed*d.z;
      drop.position.set(x + ux*travel + terminal.x*drift, y + rise, z + uz*travel + terminal.z*drift);
      direction.set(ux, speed*d.up, uz).lerp(terminal, 1 - decay);
      const size = d.size * Math.min(1.25, speed*.35, rise*16);
      drop.scale.set(size, size*(1 + .38*direction.length()), size);
      drop.quaternion.setFromUnitVectors(up, direction.normalize());
      drop.updateMatrix();
      mesh.setMatrixAt(mesh.count++, drop.matrix);
    }
  }
  function touch(point, direction, conditions) {
    entry = conditions;
    origin.copy(point);
    velocity.copy(direction).multiplyScalar(conditions.groundSpeed * carry(conditions.groundSpeed));
  }
  function update(age, power, hits, yaw) {
    mesh.count = 0;
    let count = 0;
    if (age >= 0) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      burst(age, origin.x, origin.y, origin.z, velocity.x, velocity.z,
        4.2*Math.sqrt(power), compact ? 24 : 48, c, s, 0);
      for (let i = (hits?.length ?? 0)-1; i >= 0; i--) {
        const hit = hits[i], t = age - hit.time;
        if (t < 0 || t >= 1.6) continue;
        const { right, forward, vRight, vForward, sink } = hit;
        const speed = Math.min(5, .85*sink);
        // Carry some of the local horizontal motion into the spray.
        const fraction = carry(Math.hypot(vRight, vForward));
        const x = right*c - forward*s, z = -forward*c - right*s;
        if (count < rings.length) rings[count++].set(x, z, t, speed);
        burst(t, x, hit.level, z,
          fraction*(vRight*c - vForward*s), -fraction*(vForward*c + vRight*s),
          speed, Math.ceil((compact ? 3 : 6)*speed), c, s, hit.time);
      }
    }
    mesh.visible = mesh.count > 0;
    if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    return count;
  }
  return { mesh, rings, touch, update };
}
