import * as THREE from 'three';

// A stitched, inflated course marker. Offset the tube along the true ellipse
// normal so the visible inside edge and the scoring aperture coincide.
function ribbon({ width, opening }) {
  const segments = 192, sides = 10, radius = .235;
  const positions = [], colours = [], indices = [];
  const colour = new THREE.Color();
  const a = width/2, b = opening/2;
  for (let i=0; i<segments; ++i) {
    const stripe = i % 48;
    const seam = stripe === 2 || stripe === 45;
    const white = stripe < 2 || stripe > 45 || stripe === 6 || stripe === 41;
    for (let j=0; j<=sides; ++j) {
      const v = j*2*Math.PI/sides, d = radius*(1 + Math.cos(v));
      for (let k=0; k<2; ++k) {
        const u = (i+k)*2*Math.PI/segments, x = Math.cos(u), y = Math.sin(u);
        const length = Math.hypot(b*x,a*y);
        positions.push(a*x + d*b*x/length, b*y + d*a*y/length, radius*Math.sin(v));
        colour.set(white ? 0xfffcef : seam ? 0x084963 : stripe < 6 || stripe > 41 ? 0xffd561 : 0xff6526);
        const light = .74 + .24*Math.sin(v) + .26*Math.cos(v)*y*a/length;
        colours.push(colour.r*light, colour.g*light, colour.b*light);
      }
      const n = positions.length/3 - 2;
      if (j) indices.push(n-2,n-1,n,n-1,n+1,n);
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  shape.setAttribute('color',new THREE.Float32BufferAttribute(colours,3));
  shape.setIndex(indices);
  return shape;
}

function raceNumber(number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#073b52';
  ctx.beginPath();
  ctx.arc(64,64,58,0,2*Math.PI);
  ctx.fill();
  ctx.strokeStyle = '#fffcef';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.fillStyle = '#fffcef';
  ctx.font = '900 84px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(number),64,94);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite:false }));
}

export function courseMarkers() {
  const group = new THREE.Group();
  let course;
  const gates = [];
  function select(layout) {
    if (course === layout) return;
    course = layout;
    for (const {hoop,badge} of gates) {
      group.remove(hoop);
      hoop.geometry.dispose();
      hoop.material.dispose();
      badge.material.map.dispose();
      badge.material.dispose();
    }
    gates.length = 0;
    course.forEach((gate,i) => {
      const material = new THREE.MeshBasicMaterial({ vertexColors:true, side:THREE.DoubleSide, transparent:true });
      material.forceSinglePass = true;
      const hoop = new THREE.Mesh(ribbon(gate),material), badge = raceNumber(i+1);
      hoop.position.set(gate.right, gate.height, -gate.forward);
      hoop.rotation.y = -(gate.yaw ?? 0);
      hoop.add(badge);
      group.add(hoop);
      gates.push({ hoop,badge });
    });
  }
  function update(forward, splits) {
    gates.forEach(({hoop,badge},i) => {
      const distance = course[i].forward - forward;
      const next = splits.length === i, split = splits[i];
      hoop.visible = distance > -35;
      hoop.material.color.set(split ? (split.pass ? 0x74ffd1 : 0x847e78) : 0xffffff);
      hoop.material.opacity = split ? .32 : next ? 1 : .45;
      hoop.material.depthWrite = next;
      badge.visible = next && distance > 10;
      badge.scale.setScalar(Math.max(1.7,distance*.043));
      badge.position.y = course[i].opening/2 + .5 + badge.scale.y/2;
    });
  }
  return { group, select, update };
}
