import { BufferGeometry, Mesh, ShaderMaterial, MathUtils, DoubleSide, Matrix4 } from 'three';
import { paintedParts } from './painted-parts.js';
import { placeAircraft } from './aircraft-pose.js';

// Bake just the aircraft silhouette once. No rig, instruments, shadow,
// reflection, contact tests or second flight simulation.
export function createTrialGhost(model) {
  model.updateWorldMatrix(true, true);
  const inverse = new Matrix4().copy(model.matrixWorld).invert();
  const parts = paintedParts();
  const span = model.userData.wingSpan || 32.2;
  model.traverse(node => {
    if (!node.isMesh || !/^(wing-panel|tail-skin|windshield|foam-fairing|drive-shaft-carbon|ren-cockpit-frame-foam|ren-cockpit-frame-carbon|propeller-blade)$/.test(node.name)) return;
    const shape = new BufferGeometry();
    for (const key of ['position', 'normal']) shape.setAttribute(key, node.geometry.attributes[key].clone());
    if (node.geometry.index) shape.setIndex(node.geometry.index.clone());
    shape.applyMatrix4(new Matrix4().multiplyMatrices(inverse, node.matrixWorld));
    // The dark inner panel reads against sky, the light tips against the lake.
    parts.paint(shape, node.name==='wing-panel'
      ? x => Math.abs(x)>span*.44 ? 0x8dffed : Math.abs(x)>span*.415 ? 0xffffff : 0x5430b9
      : node.name==='windshield' ? 0x202456 : 0xacfff2);
  });
  const material = new ShaderMaterial({
    vertexColors:true, transparent:true, depthWrite:false, side:DoubleSide,
    uniforms:{visibility:{value:1}, cockpit:{value:0}},
    vertexShader:`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 tint, facing, eye;
      void main(){
        vec4 p = modelViewMatrix * vec4(position,1.);
        facing = normalMatrix * normal;
        eye = -p.xyz;
        tint = color;
        // Keep thin wing skins legible edge-on at long range.
        p.xy += facing.xy * clamp((-p.z - 32.) * .0022,0.,.42);
        gl_Position = projectionMatrix * p;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader:`
      #include <logdepthbuf_pars_fragment>
      uniform float visibility, cockpit;
      varying vec3 tint, facing, eye;
      void main(){
        #include <logdepthbuf_fragment>
        float edge = 1. - abs(dot(normalize(facing),normalize(eye)));
        vec3 paint = mix(tint, vec3(.66,1.,.97), .68*pow(edge,5.));
        float alpha = visibility * mix(1.,smoothstep(1.1,5.,length(eye)),cockpit);
        gl_FragColor = vec4(paint,alpha);
        #include <colorspace_fragment>
      }`
  });
  material.forceSinglePass = true;
  const mesh = new Mesh(parts.finish(), material);
  mesh.visible = false;
  return { mesh, update(player, pose, external=false) {
    mesh.visible = false;
    if (!pose) return;
    const gap = Math.hypot(pose.right-player.right, pose.forward-player.forward, pose.height-player.height);
    material.uniforms.cockpit.value = external ? 0 : 1;
    material.uniforms.visibility.value = (external ? .32 : .16) +
      (external ? .5 : .72) * MathUtils.smoothstep(gap, 0, external ? 5 : 10);
    placeAircraft(mesh, pose);
    mesh.visible = true;
  }};
}
