import { CatmullRomCurve3, Float32BufferAttribute, SphereGeometry, TubeGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { poseTarget } from '../crew-study/deformation.js';
import { jointSurface } from '../joint-surface.js';

// Each section follows the local axis of the existing IK joint. The jersey
// gathers above the elbow, the radius widens on the thumb side of the wrist.
function sleeve(h, side) {
  return [
    [-h-26,18,21],[-h-17,34,36],[-h,46,48],[-h*.8,51,54,1],
    [-h*.56,52,55,2,side*2],[-h*.3,49,51,3,side*3],
    [-h*.23,47,49,3,side*3,.8],[-h*.13,49,52,2,side*3],
    [h*.15,48,51,1,side*2],[h*.4,45,47,-1,side],
    [h*.56,42,44,-2,0,.79],[h*.63,44,46,-1],[h*.67,44,46,-1],
    [h*.69,43,45,-1,0,.58],[h*.78,42,43,-1,0,.61],[h*.79,38,39,-1,0,.5],
    [h*.9,35,35,0,0,.84],[h,33,34,2],[h+19,25,25,3],[h+28,12,14,3],
  ];
}

function forearm(h, side) {
  return [
    [-h-27,9,11,3],[-h-21,22,24,3],[-h-10,31,32,2],[-h,34,34,1],
    [-h*.87,35,34,0,0,.91],[-h*.64,38,38,0,side*2],[-h*.42,39,40,1,side*3],
    [-h*.16,37,38,2,side*4],[h*.24,31,30,2,side*3],[h*.53,26,24,1,side*2],
    [h*.74,24,20,0,side],[h*.82,25,20,0,side*2],[h*.9,24,19,0,side,.9],
    [h,24,18],[h+10,20,15],[h+15,13,9],
  ];
}

function shapeArm(part, upper, skin) {
  const { scale, userData } = part;
  const side = Math.sign(part.position.x);
  // Ren uses metres along Y. Glider meshes are unit spheres along Z with
  // a small overlap at both ends and QX-25 also varies scale during a reach.
  const alongY = userData.jointLength != null;
  const h = alongY ? userData.jointLength*500 : scale.z*1000 - (part.parent.getObjectByName('qx-pilot-torso') ? 11 : 14);
  const rows = (upper ? sleeve : forearm)(h,side);
  const slices = 24;
  const { geometry, lights } = jointSurface(rows,upper ? 1.05 : 0,slices);
  const colors = new Float32Array(lights.length * 3);
  for (let i = 0; i < lights.length; i++) {
    const y = rows[Math.floor(i/slices)][0] / h;
    const fabric = upper && y < .79;
    const tint = fabric ? part.material.color : skin;
    const angle = (i % slices) * 2*Math.PI/slices;
    const fold = Math.cos(angle*3 - y*1.3);
    const light = lights[i] * (1 + (fabric ? .035 : .055)*fold);
    const flush = fabric ? 0 : .08*Math.max(0,upper ? y : -y);
    colors.set([tint.r*light, tint.g*light*(1-flush), tint.b*light*(1-flush)],i*3);
  }
  if (!alongY) geometry.rotateX(Math.PI/2);
  geometry.scale(.001/scale.x,.001/scale.y,.001/scale.z);
  geometry.setAttribute('color', new Float32BufferAttribute(colors,3));
  part.geometry = geometry;
  if(upper && !alongY){
    // Local +Z points towards the elbow. Compression gathers into the
    // cuff, tapering to zero on the bare skin and at the shoulder.
    poseTarget(geometry,'Elbow',(p,i,x,y,z)=>{
      const v=rows[Math.floor(i/slices)][0]/h;
      if(v>=.79||v<=-.9)return;
      const phase=2*Math.PI*(i%slices)/slices;
      const pull=Math.sin(Math.PI*(v+.9)/1.69);
      const fold=pull*(.047*Math.sin(13*v+1.7*Math.cos(phase))+.036);
      p.setXYZ(i,x*(1+fold),y*(1+fold),z-.066*pull);
    });
    part.updateMorphTargets();
  }
  part.material = part.material.clone();
  part.material.color.set(0xffffff);
  part.material.vertexColors = true;
  part.material.roughness = upper ? .88 : .67;
}

// QX-25 has separate palm placeholders. Wrap the fingers back under the bar
// and angle the thumb across the index finger, mirrored on the other grip.
function grasp(hand) {
  const side = Math.sign(hand.position.x);
  const pieces = [new SphereGeometry(1,18,12).scale(32,21,36).translate(0,1,2)];
  function finger(radius, points) {
    const path = new CatmullRomCurve3(points.map(([x,y,z]) => new Vector3(side*x,y,z)));
    pieces.push(new TubeGeometry(path,12,radius,10),
      new SphereGeometry(radius,10,6).translate(...path.points.at(-1).toArray()));
  }
  for (let i=0;i<4;i++) {
    const x = (i-1.5)*14, z = [-39,-42,-38,-31][i];
    finger([7.6,7.9,7.3,6.6][i],[[x,9,-10],[x,7,z+9],[x,-3,z],[x,-20,z+4],[x*.88,-26,z+19]]);
  }
  finger(10,[[-17,3,14],[-30,-3,-5],[-29,-17,-18],[-16,-24,-23]]);
  const s = hand.scale;
  hand.geometry = mergeGeometries(pieces).scale(.001/s.x,.001/s.y,.001/s.z);
}

export function finishPilotArms(pilot) {
  const skin = pilot.children.find(part => part.name.endsWith('forearm'))?.material.color;
  if (!skin) return;
  for (const part of pilot.children) {
    if (/^(ren-)?(upper-arm|forearm)$/.test(part.name)) shapeArm(part,part.name.endsWith('upper-arm'),skin);
    if (part.name === 'hand') grasp(part);
    if (part.name === 'finger') part.visible = false;
    if (part.name === 'pilot-grip-skin' || part.name === 'hand'){
      // Both hands share the baked Ryukai mesh. Do not displace the bar
      // contact: tighten the outer knuckles, leaving the wrist anchored.
      const pair=part.name==='pilot-grip-skin';
      if(pair)part.geometry=part.geometry.clone();
      const {x:sx,y:sy,z:sz}=part.scale;
      poseTarget(part.geometry,'Pressure',(p,i,x,y,z)=>{
        const dy=y*sy-(pair?.21:0),dz=z*sz+(pair?.788:0);
        const reach=Math.max(0,Math.min(1,-dz/.034));
        const radial=Math.max(0,Math.min(1,(Math.abs(dy)-.009)/.012));
        const squeeze=.105*reach*radial;
        p.setXYZ(i,x,y-squeeze*dy/sy,z+.0012*reach*radial/sz);
      });
      part.updateMorphTargets();
    }
  }
}
