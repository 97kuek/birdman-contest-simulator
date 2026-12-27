import { CanvasTexture, Color, DoubleSide, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { crownStrokes } from './park-style.js';

// Four cut-out crowns in a single tiny atlas, lit from the west to match the
// afternoon highlights on the lake. Harbour trees share cell 1.
function crownAtlas(random) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  for (const { type, x, y, r, color } of crownStrokes(random)) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(128*type + 64 + x, y, r, 0, Math.PI*2);
    ctx.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Scatter only on triangles from the surveyed forest. Keep the old solid
// canopy under the crowns for occlusion, including below the ridgeline.
export function addTreeCrowns(group, phone) {
  const forest = group.getObjectByName('Matsubara_hills_|_aerial_forest_canopy');
  if (!forest) return;
  let seed=291;
  const random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  // Coverage smooths the cut-out edges under MSAA, so distant crowns no
  // longer flicker as the alpha-tested silhouettes crawl between pixels.
  const material = new MeshBasicMaterial({ map:crownAtlas(random), alphaTest:.39, alphaToCoverage:true, side:DoubleSide });
  material.name = 'Matsubara forest canopy';
  material.userData.lakeHaze = true;
  const {index,attributes:{position:p,normal}} = forest.geometry;
  const step = phone ? 9 : 3;
  const capacity = Math.ceil((p.count + Math.ceil(index.count/step))/4);
  const instances = Array.from({length:4}, (_,type)=>{
    const shape = new PlaneGeometry(1,1);
    const uv=shape.attributes.uv;
    for(let i=0;i<uv.count;i++) uv.setX(i,(type+uv.getX(i))/4);
    const mesh = new InstancedMesh(shape,material,capacity);
    mesh.name='Matsubara forest crowns';
    mesh.userData.omitReflection=true;
    mesh.count=0;
    forest.add(mesh);
    return mesh;
  });
  let cursor=0;
  const matrix=new Matrix4(), tint=new Color(), neutral=new Color();
  function plant(i,j,k) {
    const mix = axis => (p[axis](i)+p[axis](j)+p[axis](k))/3;
    const x=mix('getX'), y=mix('getY'), z=mix('getZ');
    if (y<14) return;
    // Beyond the first ridge the solid canopy carries the colour.
    // Fade out individual cut-outs in favour of broad overlapping clumps.
    const range=Math.min(1,Math.max(0,(Math.hypot(x,z)-440)/1350));
    if(random()<range*(i===j?.57:.94))return;
    const species=cursor++ % 4;
    const radius=((phone?5:4)+random()*3.7)*(1+.63*range);
    const height=radius*(species===2?1.52:1.12)*(1-.36*range);
    const yaw=Math.atan2(-x,-z)+(random()-.5)*.96;
    matrix.makeRotationY(yaw).scale({x:radius*2,y:height*2,z:1});
    matrix.setPosition(x,y-height*.24,z);
    const sun=Math.max(0,normal.getY(i)*.55 - normal.getX(i)*.87 - normal.getZ(i)*.2);
    // Cool shade and warm sun, without the old blue cast on every crown.
    const lit=Math.min(1,sun), light=.95+random()*.1;
    tint.setRGB((.8+.3*lit)*light,(.88+.17*lit)*light,(1-.08*lit)*light);
    tint.lerp(neutral,range*.56);
    const trees = instances[species];
    trees.setMatrixAt(trees.count,matrix);
    trees.setColorAt(trees.count++,tint);
  }
  for (let i=0;i<p.count;i++) plant(i,i,i);
  for (let i=0;i<index.count;i+=step) plant(index.getX(i),index.getX(i+1),index.getX(i+2));
  return material;
}

// The regional map covers over a kilometre. Give the beach its own
// high-resolution mask, sampled only on sand. Use alpha, no shadow draws.
function beachOcclusion(group,sun,compact,objects) {
  const sand=group.getObjectByName('松原浜_|_汀線から松林までの砂礫浜')?.material;
  if (!sand) return;
  const canvas=document.createElement('canvas');
  const size=compact?512:1024;
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  ctx.scale(size/256,size/256);
  ctx.translate(-56,48);
  const angle=Math.atan2(-sun.z,-sun.x);
  function spot(x,z,w,h,a,alpha) {
    ctx.save();
    ctx.translate(x,z);
    ctx.rotate(a);
    ctx.scale(w,h);
    const edge=ctx.createRadialGradient(0,0,.12,0,0,1);
    edge.addColorStop(0,'rgba(0,0,0,'+alpha+')');
    edge.addColorStop(.55,'rgba(0,0,0,'+alpha*.73+')');
    edge.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=edge;
    ctx.fillRect(-1,-1,2,2);
    ctx.restore();
  }
  for (const [x,z,w,h,rotation] of objects) {
    if(x<48 || x>320 || z<-56 || z>216) continue;
    spot(x,z,w*1.24,h*1.2,rotation??angle,.66);
    if(rotation!=null) {
      ctx.save();
      ctx.translate(x+(h>1?3.9:.58),z+(h>1?.96:.14));
      ctx.rotate(rotation);
      ctx.fillStyle='rgba(0,0,0,.46)';
      ctx.fillRect(-w,-h,w*2,2*h);
      ctx.restore();
    } else if(h>.24) {
      spot(x+h*.94,z+h*.22,h*1.85,w*1.2,angle,.47);
    }
  }
  const matrix=new Matrix4();
  group.traverse(m=>{
    if(!m.isInstancedMesh || m.material.userData.sourceImage!=='terrain/matsubara-pine-bough.png')return;
    for(let i=0;i<m.count;i++) {
      m.getMatrixAt(i,matrix);
      const x=matrix.elements[12],z=matrix.elements[14],h=matrix.elements[5];
      if(x<56 || x>312 || z<-48 || z>208)continue;
      spot(x,z,.95,.72,angle,.75);
      spot(x+3*h,z+h,4.5*h,2.6*h,angle,.42);
    }
  });
  const map=new CanvasTexture(canvas);
  map.flipY=false;
  map.anisotropy=4;
  const previous=sand.onBeforeCompile, key=sand.customProgramCacheKey();
  sand.customProgramCacheKey=()=>key+'|sandAO';
  sand.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    shader.uniforms.sandAO={value:map};
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec2 beachPoint;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\n beachPoint=position.xz;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nuniform sampler2D sandAO; varying vec2 beachPoint;')
      .replace('#include <opaque_fragment>',`
        vec2 uvAO=(beachPoint-vec2(56.,-48.))/256.;
        vec2 edge=min(uvAO,1.-uvAO);
        float shade=texture2D(sandAO,uvAO).a*smoothstep(.0,.03,min(edge.x,edge.y));
        outgoingLight*=1.-vec3(.85,.75,.58)*shade;
        #include <opaque_fragment>`);
  };
}

// Project the roof triangles and pine crowns onto the near orthophoto once.
// A static shadow atlas avoids another shadow pass on the lake and in mirrors.
export function shoreShadows(group, bounds, sun, phone, quayShade = []) {
  beachOcclusion(group,sun,phone,quayShade);
  const [left, top, right, bottom] = bounds;
  const canvas = document.createElement('canvas');
  canvas.width = phone ? 512 : 1024;
  canvas.height = canvas.width * 1.5;
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / (right - left), canvas.height / (bottom - top));
  ctx.translate(-left, -top);
  ctx.fillStyle = 'white';
  ctx.fillRect(left, top, right - left, bottom - top);
  const dx = -sun.x / sun.y, dz = -sun.z / sun.y;
  ctx.fillStyle = '#818688';
  for (const [x,z,w,h] of quayShade) {
    ctx.beginPath();
    ctx.ellipse(x + dx*h*.48, z + dz*h*.48, w*1.4, h, Math.atan2(dz, dx), 0, Math.PI*2);
    ctx.fill();
  }
  const m = new Matrix4();
  group.traverse(mesh => {
    const spec = mesh.material?.userData;
    if (!spec || mesh.terrainStrip?.start) return;
    if (spec.sourceImage === 'terrain/matsubara-pine-bough.png' && mesh.isInstancedMesh) {
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        const x = m.elements[12], z = m.elements[14], h = m.elements[5];
        ctx.fillStyle = '#999';
        ctx.beginPath();
        ctx.ellipse(x, z, h*.42, h*.32, 0, 0, Math.PI*2);
        ctx.ellipse(x + dx*h*.72, z + dz*h*.72, h*.79, h*.46, Math.atan2(dz, dx), 0, Math.PI*2);
        ctx.fill();
      }
    }
    if (spec.sourceImage !== 'terrain/matsubara.webp' || spec.relief || !mesh.geometry.index) return;
    const { index, attributes: { position } } = mesh.geometry;
    ctx.fillStyle = '#777';
    for (let i = 0; i < index.count; i += 3) {
      ctx.beginPath();
      for (let j = 0; j < 3; j++) {
        const k = index.getX(i+j);
        const h = Math.max(0, position.getY(k) - 2.5);
        ctx.lineTo(position.getX(k) + dx*h, position.getZ(k) + dz*h);
      }
      ctx.fill();
    }
  });
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  const receivers = new Set();
  group.traverse(({ material }) => {
    const spec = material?.userData;
    if (spec?.flatlandMask || spec?.sourceImage === 'terrain/matsubara-sand-grain.webp') receivers.add(material);
  });
  for (const material of receivers) {
    const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '|shoreShadows';
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      shader.uniforms.shoreShade = { value: texture };
      shader.uniforms.shoreBounds = { value: bounds };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec4 shoreBounds; varying vec2 shadeUv;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          shadeUv = (position.xz - shoreBounds.xy) / (shoreBounds.zw - shoreBounds.xy);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D shoreShade; varying vec2 shadeUv;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float occlusion = 1. - texture2D(shoreShade, shadeUv).r;
          // Clear, cool shade that keeps the ground colour readable.
          diffuseColor.rgb *= 1. - occlusion * vec3(.96, .87, .66);`);
    };
  }
}
