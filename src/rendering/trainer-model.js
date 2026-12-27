import * as T from 'three';
import { createAircraft } from './aircraft.js';
import { bindWingFlex } from './aircraft/wing-flex.js';
import { wingBendShape, wingTwistShape } from '../domain/wing-structure.js';
import { trainerSettings, wingRise, sparZ, wingSection } from '../domain/trainer.js';

function loft(rows, sides, vertex) {
  const positions = [], colors = [], faces = [];
  for (let i=0; i<rows.length; i++) {
    for (let j=0; j<sides; j++) {
      const k = i*sides+j, n = i*sides+(j+1)%sides;
      const { xyz, paint } = vertex(rows[i],2*Math.PI*j/sides,i);
      positions.push(...xyz);
      colors.push(...paint.toArray());
      if (i) faces.push(k-sides,n-sides,k,k,n-sides,n);
    }
  }
  const geometry = new T.BufferGeometry();
  const attribute = data => new T.Float32BufferAttribute(data,3);
  geometry.setAttribute('position',attribute(positions));
  geometry.setAttribute('color',attribute(colors));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}

const color = hex => new T.Color(hex);
const stations = count => Array.from({length:count+1},(_,i)=>i/count);
export { sparZ };

// Keep every rib and all four flex modes. The cross section, paint and
// flex constants are shared across vertices at a station, not across edits.
const ring=Array.from({length:28},(_,j)=>{
  const t=2*Math.PI*j/28;
  return {u:.5-.5*Math.cos(t),sine:Math.sin(t)};
});
function wingPanel(d, sign) {
  const rows = new Set([d.joint/100,.81,.811,.84,.841,.875,.876,.99,.998,1]);
  for (const f of stations(48)) {
    rows.add(f);
    if (f) rows.add(f-.001);
    if (f<1) rows.add(f+.001);
  }
  const sides=ring.length, count=rows.size*sides;
  const attribute=()=>new T.BufferAttribute(new Float32Array(count*3),3);
  const xyz=attribute(), paint=attribute(), bend=attribute(), twist=attribute();
  const up=attribute(), down=attribute();
  const faces=new Uint16Array((count-sides)*6);
  const base=color(d.colors.wing), tip=color(d.colors.tip), trim=color(d.colors.body);
  let k=0,index=0;
  for(const f of [...rows].sort((a,b)=>a-b)) {
    const x=sign*d.span*f/2, y0=.555+wingRise(d,x), z0=sparZ(f);
    const out=Math.max(0,Math.abs(x)-.6);
    const factor=wingTwistShape(f), slope=wingBendShape('ryukai',f);
    const rib=Math.abs(f*48-Math.round(f*48))<.001;
    for (const {u,sine} of ring) {
      const {dy,dz}=wingSection(d,f,u,sine);
      const y=y0+dy, rise=y-.555, shade=u<.018 || u>.96 ? .78 : 1;
      xyz.setXYZ(k,x,y,z0+dz);
      // Swept stripes wrap around the airfoil and follow its flex in flight.
      const stripe=f-.075*(1-u);
      const tint=f>=.976 || (stripe>=.78 && stripe<.82) || (u>.96 && f<.78) ? trim :
        stripe>=.85 || (stripe>.7 && stripe<.72) || (f<.27 && u<.17) ? tip : base;
      const value=shade*(rib ? .69 : 1);
      paint.setXYZ(k,tint.r*value,tint.g*value,tint.b*value);
      bend.setY(k,slope);
      twist.setXYZ(k,0,-dz*factor,dy*factor);
      up.setXYZ(k,-sign*(out+rise),out-rise,0);
      down.setXYZ(k,sign*(rise-out),-out-rise,0);
      if (k>=sides) {
        const n=(k+1)%sides?k+1:k+1-sides;
        faces[index++]=k-sides;faces[index++]=n-sides;faces[index++]=k;
        faces[index++]=k;faces[index++]=n-sides;faces[index++]=n;
      }
      k++;
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',xyz);
  geometry.setAttribute('color',paint);
  geometry.setIndex(new T.BufferAttribute(faces,1));
  geometry.morphTargetsRelative=true;
  geometry.morphAttributes.position=[bend,twist,up,down];
  geometry.computeVertexNormals();
  return geometry;
}

// All tail coordinates rotate about the same transverse attachment line.
// Local +z points aft. A positive angle lifts the leading edge.
export function tailPoint(d,x,aft,up=0) {
  const angle=d.tailIncidence*Math.PI/180;
  const c=Math.cos(angle),s=Math.sin(angle);
  return [x,.721+up*c-aft*s,3.045+aft*c+up*s];
}

function stabilizer(d,fin) {
  const rows = fin ? stations(54) : stations(84);
  return loft(rows,20,(station,t,i) => {
    const f = fin ? station : Math.abs(2*station-1);
    const chord = (fin ? .635-.265*f : .632-.251*f*f)*(1-.995*T.MathUtils.smoothstep(f,.92,1));
    const aft = -.5*chord*Math.cos(t), thick = .047*chord*Math.sin(t);
    const paint = color(fin ? (f>.72 && f<.81 ? d.colors.tail : d.colors.fin) : f>.83 ? d.colors.fin : d.colors.tail);
    if (i%4===0) paint.multiplyScalar(.80);
    return { paint, xyz:fin ? [thick,.54+1.29*f,.09+.34*f**1.6+aft] :
      tailPoint(d,(station-.5)*d.tail,.16*f*f+aft,thick) };
  });
}

function shell(d,glass) {
  const ribs = glass ? [[-1.53,.01,.29,.01],[-1.49,.104,.29,.123],[-1.38,.17,.3,.2],
    [-1.12,.239,.309,.278],[-.78,.277,.32,.326],[-.46,.287,.323,.334]] :
    [[-.46,.287,.323,.334],[-.41,.288,.323,.334],[-.39,.288,.323,.334],[0,.292,.325,.335],
      [.65,.263,.335,.31],[.94,.219,.365,.25],[1.27,.135,.445,.145],[1.58,.047,.487,.048]];
  const cosines = [], sines = [];
  const geometry = loft(ribs,40,([z,w,mid,h],t,i) => {
    const x = w*Math.sin(t), y = mid+h*Math.cos(t);
    const paint = color(glass ? '#6391aa' : i===1 || Math.abs(y-(.21+.14*z))<.029 ? '#ebe6cf' : d.colors.body);
    const door = y<.33 && z>=0 && z<1.27;
    cosines.push(0,door ? .33-y : 0,0);
    sines.push(door ? Math.sign(x)*(.33-y) : 0,0,0);
    return { xyz:[x,y,z], paint };
  });
  if (!glass) {
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = [cosines,sines].map(a=>new T.Float32BufferAttribute(a,3));
  }
  return geometry;
}

// Retain the instrument mount, pilot rig and controls. The lifting surfaces,
// fairing, glazing and paint are dedicated to the fictional aircraft.
export function trainerModel() {
  const model = createAircraft();
  const posePilot = model.userData.poseMechanisms;
  for (const part of [...model.children]) {
    if (/^pod-|^canopy-seams|^stabilizer-ribs/.test(part.name)) part.removeFromParent();
  }
  const film = new T.MeshStandardMaterial({vertexColors:true, side:T.DoubleSide, roughness:.43});
  const shellFilm = film.clone();
  const tailFilm = film.clone();
  const wing = model.getObjectByName('main-wing');
  const rudder = model.getObjectByName('rudder-hinge');
  const pilot = model.getObjectByName('pilot');
  const pod = model.getObjectByName('pilot-pod');
  const nose = model.getObjectByName('clear-nose');
  const tail = model.getObjectByName('horizontal-tail');
  const boom = model.getObjectByName('tail-boom');
  boom.material = boom.material.clone();
  wing.clear();
  rudder.clear();
  const fin = new T.Mesh(undefined,film);
  rudder.add(fin);
  const panels = [-1,1].map(wingSide => {
    const mesh = new T.Mesh(undefined,film);
    mesh.userData = { wingSide,referenceTip:.753 };
    mesh.frustumCulled = false;
    wing.add(mesh);
    return mesh;
  });
  const flex = bindWingFlex(model);
  model.userData.poseMechanisms = sample => {
    posePilot(sample);
    flex(sample);
  };
  const parts = model.children.map(part => ({part,z:part.position.z}));
  let previous;
  function replace(mesh,geometry,material=film) {
    if (previous) mesh.geometry.dispose();
    mesh.geometry = geometry;
    mesh.material = material;
    mesh.castShadow = mesh.receiveShadow = true;
    if (mesh !== pod) mesh.updateMorphTargets();
  }
  replace(nose,shell(null,true),new T.MeshStandardMaterial({vertexColors:true,transparent:true,
    opacity:.27,depthWrite:false,roughness:.12,side:T.DoubleSide}));
  nose.castShadow = false;
  return profile => {
    const { trainer:d, cg, boomDelta } = profile;
    const changed = (...keys) => keys.some(k => previous?.[k] !== d[k] || previous?.colors[k] !== d.colors[k]);
    if (changed('span','joint','angle','incidence','wing','tip')) {
      for (const mesh of panels) replace(mesh,wingPanel(d,mesh.userData.wingSide));
    }
    if (changed('body')) replace(pod,shell(d,false),shellFilm);
    if (changed('tail','fin','tailIncidence')) {
      replace(tail,stabilizer(d,false),tailFilm);
    }
    if (changed('tail','fin')) {
      replace(fin,stabilizer(d,true));
    }
    boom.material.color.set(d.colors.boom);
    previous = d;
    model.userData.trainer = d;
    model.userData.wingSpan = d.span;
    for (const { part, z } of parts) {
      part.position.z = z-cg;
      if (part === pilot) part.position.z += profile.seatOffset;
      if (part === wing) part.position.z = z+profile.wingAft;
      if (part === boom || part.name === 'boom-collar') {
        part.position.z += boomDelta*(z-1.02)/trainerSettings.boom.initial;
        if (part === boom) part.scale.z = d.boom/trainerSettings.boom.initial;
      }
      if (part === tail || part === rudder || part.name.startsWith('tail-linkage-')) part.position.z += boomDelta;
    }
    return model;
  };
}
