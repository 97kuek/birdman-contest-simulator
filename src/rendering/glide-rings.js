import * as THREE from 'three';

import { windAt } from '../domain/weather.js';

// A round inflatable arch. The lake hides its submerged arc.
function ribbon({ width, opening }) {
  const segments = 192, sides = 10, radius = .34;
  const positions = [], colours = [], indices = [];
  const colour = new THREE.Color();
  const a = width/2;
  for (let i=0; i<segments; ++i) {
    const stripe = i % 48;
    const seam = stripe === 2 || stripe === 45;
    const white = stripe < 2 || stripe > 45 || stripe === 6 || stripe === 41;
    for (let j=0; j<=sides; ++j) {
      const v = j*2*Math.PI/sides, d = radius*(1 + Math.cos(v));
      for (let k=0; k<2; ++k) {
        const u = (i+k)*2*Math.PI/segments, x = Math.cos(u), y = Math.sin(u);
        positions.push((a+d)*x, (a+d)*y, radius*Math.sin(v));
        colour.set(white ? 0xfffcef : seam ? 0x084963 : stripe < 6 || stripe > 41 ? 0xffd561 : 0xff6526);
        const light = .74 + .24*Math.sin(v) + .26*Math.cos(v)*y;
        colours.push(colour.r*light, colour.g*light, colour.b*light);
      }
      const n = positions.length/3 - 2;
      if (j) indices.push(n-2,n-1,n,n-1,n+1,n);
    }
  }
  // Paint the height window into the same draw call. The centre of
  // each line marks the target height, with some leeway for gusts.
  function dash(x, y, w, h, z, tint) {
    const n = positions.length/3;
    colour.set(tint);
    for (const side of [-1,1]) for (const up of [-1,1]) {
      positions.push(x+side*w/2,y+up*h/2,z);
      colours.push(colour.r,colour.g,colour.b);
    }
    indices.push(n,n+1,n+2,n+2,n+1,n+3);
  }
  for (const sign of [-1,1]) {
    const y = sign*opening/2;
    const step = Math.sqrt(a*a-y*y)/14;
    for (let i=-13; i<=13; i++) {
      if (Math.abs(i) < 4) continue;
      dash(i*step,y,step*.77,.22,-.015,0x09405d);
      dash(i*step,y,step*.71,.145,0,0xffffff);
    }
    for (const side of [-1,1]) {
      dash(side*13.6*step,y,step,.58,0,0xffffff);
      dash(side*13.6*step,y,step*.75,.32,.02,0xff6320);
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

// A small striped streamer above the number bends in the local wind.
// Keep the same geometry and buffer while flying and scrubbing the replay.
function streamer() {
  const cloth = new THREE.PlaneGeometry(1,1,12,1);
  const pos = cloth.attributes.position, colours = [];
  for (let i=0;i<pos.count;i++) colours.push(1, i%13 < 3 || i%13 > 9 ? .24 : .88, .025);
  cloth.setAttribute('color',new THREE.Float32BufferAttribute(colours,3));
  const mesh = new THREE.Mesh(cloth,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));
  mesh.frustumCulled = false;
  return {mesh, update(gate, weather, offset, time, motion) {
    const {crosswind,headwind,updraft} = windAt(weather, {
      forward:gate.forward,right:gate.right,height:gate.height+gate.opening/2+2,gustOffset:offset,
    },time);
    const speed = Math.hypot(crosswind,headwind);
    const yaw = Math.atan2(-crosswind,headwind) + gate.yaw;
    const length = 5.4*Math.min(1,speed/.95);
    for (let i=0;i<pos.count;i++) {
      const u = (i%13)/12;
      const ripple = motion ? Math.sin(10*u-8*time)*u*.22 : 0;
      pos.setXYZ(i,Math.sin(yaw)*length*u, (i<13?1:-1)*(.52-.33*u)
        + (updraft*4-1.45/(1+speed*speed*3))*u+ripple,Math.cos(yaw)*length*u);
    }
    pos.needsUpdate = true;
  }};
}

export function courseMarkers() {
  const group = new THREE.Group();
  let course;
  const gates = [];
  function select(layout) {
    if (course === layout) return;
    course = layout;
    for (const {hoop,badge,flag} of gates) {
      group.remove(hoop);
      hoop.geometry.dispose();
      hoop.material.dispose();
      badge.material.map.dispose();
      badge.material.dispose();
      flag.mesh.geometry.dispose();
      flag.mesh.material.dispose();
    }
    gates.length = 0;
    course.forEach((gate,i) => {
      const material = new THREE.MeshBasicMaterial({ vertexColors:true, side:THREE.DoubleSide, transparent:true });
      material.forceSinglePass = true;
      const hoop = new THREE.Mesh(ribbon(gate),material), badge = raceNumber(i+1);
      hoop.position.set(gate.right, gate.height, -gate.forward);
      hoop.rotation.y = -(gate.yaw ?? 0);
      const flag = streamer();
      hoop.add(badge,flag.mesh);
      group.add(hoop);
      gates.push({ hoop,badge,flag });
    });
  }
  function update(sample, splits, weather, motion) {
    const {forward,gustOffset,t} = sample;
    gates.forEach(({hoop,badge,flag},i) => {
      const distance = course[i].forward - forward;
      const next = splits.length === i, split = splits[i];
      hoop.visible = distance > -35;
      hoop.material.color.set(split ? (split.pass ? 0x74ffd1 : 0x847e78) : 0xffffff);
      hoop.material.opacity = split ? .24 : next ? 1 : .25;
      hoop.material.depthWrite = next;
      badge.visible = next && distance > 10;
      badge.scale.setScalar(Math.max(1.7,distance*.043));
      badge.position.y = course[i].opening/2 + .22 + badge.scale.y/2;
      flag.mesh.visible = badge.visible;
      if (flag.mesh.visible) {
        flag.mesh.position.y = badge.position.y + badge.scale.y/2 + .35;
        flag.update(course[i],weather,gustOffset,sample.windTime ?? t,motion);
      }
    });
  }
  return { group, select, update };
}
