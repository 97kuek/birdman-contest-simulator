import { BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, SphereGeometry, TubeGeometry, Vector3 } from 'three';
import { jointSurface } from './joint-surface.js';

// Cross sections are in millimetres in the rest frame of each Blender joint.
// The local Z offsets trace the spine, kneecap and Achilles tendon.
export function runnerAnatomy(parts, name, profile, kit) {
  const { skin, side } = profile;
  const { cloth, trim, hem } = kit;
  const sign = name.startsWith('L_') ? -1 : 1;
  const navy = '#182538', binding = '#314156', ivory = '#f0f4f1';
  const build = side === 0 ? 1.04 : side < 0 ? .98 : .93;
  function add(geometry, tint, lights) {
    geometry.scale(.001,.001,.001);
    geometry.deleteAttribute('uv');
    const rgb = new Color(tint);
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < colors.length / 3; i++) {
      const c = lights?.[i] ?? 1;
      colors[i*3] = c*rgb.r;
      colors[i*3+1] = c*rgb.g;
      colors[i*3+2] = c*rgb.b;
    }
    geometry.setAttribute('color', new Float32BufferAttribute(colors,3));
    parts.push(geometry);
  }
  function oval(tint, x,y,z, w,h,d, pitch=0, roll=0) {
    add(new SphereGeometry(1,12,8).scale(w,h,d).rotateX(pitch).rotateZ(roll).translate(x,y,z), tint);
  }
  function piping(tint, radius, points) {
    const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
    add(new TubeGeometry(curve, Math.max(4, points.length*2), radius, 6), tint);
  }
  function loft(tint, rows, folds=0, count=20) {
    const { geometry, lights, xyz } = jointSurface(rows,folds,count,build);
    add(geometry,tint,lights);
    if (tint === cloth && name === 'Torso') {
      // Sew the racing stripe directly into the fabric. Derive both edges
      // from the folded surface to avoid hovering seams on slimmer runners.
      for (const i of [0, count/2]) {
        const strip = [], triangles = [];
        for (let j=0; j<rows.length-2; j++) {
          for (const offset of [-1,0,1]) {
            const k = 3*(j*count+(i+offset+count)%count);
            strip.push(xyz[k]*1.013,xyz[k+1],xyz[k+2]);
          }
          if (!j) continue;
          for (const k of [3*j,3*j+1]) triangles.push(k-3,k,k+1,k-3,k+1,k-2);
        }
        const stripe = new BufferGeometry();
        stripe.setAttribute('position',new Float32BufferAttribute(strip,3));
        stripe.setIndex(triangles);
        stripe.computeVertexNormals();
        add(stripe,hem);
      }
    }
  }
  if (name === 'Torso') {
    loft(navy,[[-116,101,93,8],[-87,149,111,11],[-28,167,114,9],[58,135,94]],1.7);
    loft(skin,[[449,91,79,1],[509,66,63,2,0,.76],[551,54,57,-2,0,.68],[601,56,58,-11,0,.65],[629,55,53,-12]],0);
    loft(cloth,[[-4,158,117,8,0,.65],[1,162,119,11],[7,159,116,11],
      [14,151,108,12,0,.69],[32,155,114,10],[62,149,106,9],[81,143,105,8,0,.82],
      [98,149,112,6],[152,141,104,6],[217,148,109,4],[283,162,116,2],
      [332,172,121,-2],[375,179,122,-1],[420,191,110],[458,186,94,3],
      [482,153,83,6],[499,116,77,5],[513,72,68]],2.7,32);
    loft(hem,[[500,86,82,0],[516,77,74],[521,69,70]]);
    loft(trim,[[503,86,84],[508,84,82]]);
    for (const i of [-1,1]) {
      piping(hem,3,[[i*150*build,5,-32],[i*138*build,165,-27],[i*157*build,320,-45],[i*163*build,390,-48]]);

      // Narrow contrasting team chevrons across the back.
      for (const h of [0,18]) piping(trim,4,[[0,330+h,122],[i*59,355+h,115],[i*118,380+h,91]]);
    }

  } else if (name.endsWith('ArmUpper')) {
    loft(skin,[[-345,19,20,4],[-331,32,34,5],[-310,36,39,6],[-281,36,37,4],
      [-234,42,45,-1],[-200,47,50,-3],[-155,47,51,0,0,.72],[-95,52,55]]);
    loft(cloth,[[-177,59,61,0,0,.72],[-163,61,64],[-130,60,64,4],[-94,65,69,1],
      [-62,68,73],[-23,68,76],[3,64,73],[19,57,66,2,-sign*9],[33,42,53,3,-sign*16],[40,21,31,3,-sign*22]],1.5);
    loft(hem,[[-181,59,62],[-167,62,65]]);
    loft(trim,[[-170,63,66],[-163,63,66]]);
  } else if (name.endsWith('ArmLower')) {
    loft(skin,[[-302,20,16],[-290,25,18,0,0,.89],[-279,26,21,1,sign*2],
      [-267,25,20,1,sign*2],[-240,24,22,2,sign*3],[-193,28,27,3,sign*4],
      [-142,34,35,4,sign*5],[-96,39,42,5,sign*4],[-66,42,43,5,sign*2],
      [-43,41,40,4],[-21,38,36,3,0,.9],[-5,36,35,5],[14,31,30,7],[28,18,18,8],[32,8,9,8]]);
    if (sign < 0 && side !== 1) {
      loft(navy,[[-263,28,27],[-239,28,27]]);
      oval('#425364',-25,-251,0,9,18,17);
      oval('#101f28',-30,-251,0,6,15,14);
    }
  } else if (name.endsWith('ArmEnd')) {
    oval(skin,0,-4,-19,36,27,42);
    for (let k=0; k<4; k++) {
      const x = sign*(k-1.5)*16, z = -69 + [3,0,4,12][k];
      const radius = [8.6,9,8.1,7.2][k];
      const tip = x*.88, curl = [0,2,4,7][k];
      oval(skin,x,4,z+16,radius+1,11,16);
      piping(skin,radius,[[x,4,-39],[x,2,z+8],[x,-9,z],[tip,-24+curl,z+2]]);
      piping(skin,radius*.87,[[tip,-22+curl,z+2],[tip,-33+curl,z+8],[tip,-35+curl,z+18]]);
      oval(skin,tip,-35+curl,z+18,radius*.87,radius*.87,9);
      oval('#c78f76',tip,-41+curl,z+18,4.6,1.4,6);
    }
    piping(skin,11,[[-sign*21,1,-4],[-sign*33,-10,-31],[-sign*28,-25,-46],[-sign*18,-31,-49]]);
  } else if (name.endsWith('LegUpper')) {
    loft(skin,[[-450,25,30,0],[-432,44,48,-4],[-408,50,55,-8],[-385,52,56,-6],
      [-356,54,53,-4],[-325,59,57,-4,-sign*4],[-276,63,67,0],[-220,68,74,0,0,.68],[-157,72,82]]);
    loft(navy,[[-247,78,83],[-235,79,85],[-198,77,87],[-154,83,95,4],[-91,88,100,8],
      [-47,92,106,13],[0,85,99,13],[33,61,77,14]],1.9);
    loft(binding,[[-249,79,85],[-239,80,86]]);
    piping(hem,5,[[sign*81*build,-235,2],[sign*84*build,-150,2],[sign*93*build,-62,5]]);
  } else if (name.endsWith('LegLower')) {
    loft(skin,[[-410,31,32],[-359,30,32],[-301,30,34,4],[-244,35,41,7],[-202,42,48,10],
      [-165,48,54,13],[-125,52,58,14],[-96,51,56,11],[-65,45,48,6],[-28,44,46,2],
      [0,47,49,-1],[25,40,38],[38,24,26]]);
    loft(ivory,[[-420,36,40],[-381,38,40],[-347,34,37,2],[-293,33,38,4],[-285,34,39,4]],.6);
    for (const y of [-312,-299]) loft(binding,[[y,35,40,4],[y+6,35,40,4]]);
  } else return false;
  return true;
}
