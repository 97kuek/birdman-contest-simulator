import { CatmullRomCurve3, Mesh, MeshStandardMaterial, TubeGeometry, Vector3, Bone, Float32BufferAttribute, MathUtils, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three';
import { finishPilotArms } from './aircraft/arm-detail.js';

// Bake subtle skin variation and occlusion into existing vertex colours. The
// faces share the same topology but have different origins and helmets.
export function shadeFace(geometry, x0, eyeY, frontZ, brim) {
  const { position, color, normal } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(position.getX(i) - x0);
    const y = position.getY(i) - eyeY;
    const z = position.getZ(i) - frontZ;
    const r = color.getX(i), g = color.getY(i), b = color.getZ(i);
    if (y < -.16 || y > .16 || x > .115 || z < -.04 || z > .24 || r < .24 || g > .72*r) continue;
    const cheek = Math.exp(-(((x-.051)/.027)**2 + ((y+.028)/.023)**2)) * (1-MathUtils.smoothstep(z,.065,.11));
    const socket = Math.exp(-(((x-.034)/.022)**2 + (y/.013)**2)) * (1-MathUtils.smoothstep(z,.045,.08));
    const shade = 1 - .2*socket - .23*Math.max(0, -normal.getY(i))
      - brim*MathUtils.smoothstep(y, -.018, .052) - .22*(1-MathUtils.smoothstep(y, -.12, -.065));
    color.setXYZ(i, r * shade * (1 + .12*cheek), g * shade * (1 - .14*cheek), b * shade * (1 - .08*cheek));
  }
  color.needsUpdate = true;
}

export function finishPilot(model) {
  const pilot = model.getObjectByName('pilot');
  if (pilot) finishPilotArms(pilot);
  // Restoring the part names during GLB import replaces the artist's face
  // label. Find the coloured head inside the pilot's rig after that step.
  let face;
  pilot?.traverse(node => {
    const bounds = node.geometry?.boundingBox;
    if (!node.geometry?.attributes.color || !bounds) return;
    const size = bounds.getSize(new Vector3());
    if (size.x > .17 && size.x < .21 && size.y > .2 && size.y < .28 && size.z < .27) face = node;
  });
  if (!face) return;
  const helmet = pilot.getObjectByName('seated-pilot-helmet');
  if (helmet) {
    // Low ribs and the chin harness stay behind the cockpit near plane.
    const shell = new MeshStandardMaterial({ color: 0x27333f, roughness: .53 });
    const trim = new MeshStandardMaterial({ color: 0xc5362c, roughness: .35 });
    function detail(points, radius, material) {
      const path = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
      const part = new Mesh(new TubeGeometry(path, 16, radius, 6), material);
      part.castShadow = true;
      helmet.add(part);
    }
    for (const side of [-1,1]) {
      const x = .028 + side*.09;
      detail([[x,.80,.108],[x,.744,.135],[x,.697,.151],[.028+.065*side,.656,.102],[.028,.64,.097]],.005,shell);
      detail([[x,.706,.151],[x,.747,.20],[x,.798,.222]],.004,shell);
      for (const offset of [.031,.061]) {
        const points = [];
        const k = Math.sqrt(1-(offset/.112)**2);
        for (let i=0;i<=12;i++) {
          const a = -.97+i*.19;
          points.push([.028+side*offset, .824+k*.087*Math.cos(a),.169+k*.137*Math.sin(a)]);
        }
        detail(points,.005,offset === .031 ? trim : shell);
      }
    }
  }
  face.geometry = face.geometry.clone();
  face.material = face.material.clone();
  face.material.roughness = .68;
  const { min, max } = face.geometry.boundingBox;
  shadeFace(face.geometry, 0, (min.y + max.y) / 2, min.z, .32);
}

// A soft two-bone neck turns the head and cap together. The upper body,
// hands on the helm and boat-camera mount keep their authored positions.
export function rigHelmsman(group) {
  const driver = group.getObjectByName('Helmsman');
  if (!driver?.isMesh) return () => {};
  const geometry = driver.geometry.clone();
  shadeFace(geometry, .4, 1.306, .395, .42);
  const { position, color } = geometry.attributes;
  const indices = new Uint16Array(position.count*4);
  const weights = new Float32Array(position.count*4);
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const turn = MathUtils.smoothstep(y, 1.174, 1.228);
    indices[i*4+1] = 1;
    weights[i*4] = 1-turn;
    weights[i*4+1] = turn;
    // Shade the ribbing and binding around the orange flotation panels.
    if (color.getX(i) > .8 && color.getY(i) < .27) {
      const light = .78 + .19 * MathUtils.smoothstep(y,.78,1.15) + .05*Math.cos(y*102);
      color.setXYZ(i, color.getX(i)*light, color.getY(i)*light, color.getZ(i)*light);
    }
  }
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
  const body = new Bone(), head = new Bone();
  head.position.set(.4,1.185,.51);
  body.add(head);
  const actor = new SkinnedMesh(geometry, driver.material);
  actor.name = driver.name;
  actor.position.copy(driver.position);
  actor.quaternion.copy(driver.quaternion);
  actor.scale.copy(driver.scale);
  actor.castShadow = actor.receiveShadow = true;
  actor.add(body);
  driver.parent.add(actor);
  actor.bind(new Skeleton([body, head]));
  for (const detail of [...driver.children]) head.attach(detail);
  driver.removeFromParent();
  return (time, turn) => {
    head.rotation.y = -.14 - MathUtils.clamp(turn * .68, -.27, .27) + Math.sin(time * .81) * .075;
    head.rotation.x = .035 + .022 * Math.sin(time * 1.35);
  };
}
