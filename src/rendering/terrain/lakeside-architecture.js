import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three';
import { addTerrainHaze } from './assets.js';
import { paintFacades, park, parkTone } from './park-style.js';

// The survey exporter uses one UV band per storey. Read the upper horizontal
// edge of each quad in winding order, so even non-rectangular facades keep
// their own orientation. The street fittings are illustrative.
function streetFronts(mesh, range) {
  const { index, attributes: { position: p, uv } } = mesh.geometry;
  const floors = new Map();
  for (let i=0; i<index.count; i+=3) {
    const a=index.getX(i), b=index.getX(i+1), c=index.getX(i+2);
    const top=p.getY(b), base=p.getY(a), band=Math.round(uv.getY(b)*4);
    if (top-base<1.8 || top!==p.getY(c) || band>2) continue;
    const x=p.getX(b), z=p.getZ(b), dx=p.getX(c)-x, dz=p.getZ(c)-z;
    const length=Math.hypot(dx,dz);
    // Wall outlines run clockwise in XZ. The lake-facing normal is
    // (-dz,dx), the same local +Z used for the projecting details below.
    if (length<2.5 || Math.hypot(x,z)>range || x*dz-z*dx < 0) continue;
    const key = [x,z,dx,dz].join(',');
    if (!floors.has(key)) floors.set(key,[]);
    floors.get(key).push({x,z,top,base,length,band,cos:dx/length,sin:dz/length,
      bays:Math.max(1,Math.round(Math.abs(uv.getX(c)-uv.getX(b))))});
  }
  return floors;
}

// Both lakeside hotels share a vertex-painted material. Reuse the authored
// silhouettes and glass instead of fitting an extra stack of lit boxes.
function paintLodges(material) {
  const glow={value:0};
  material.userData.lodgeLight=glow;
  material.customProgramCacheKey=()=>'lake-terraces';
  material.onBeforeCompile=shader=>{
    shader.uniforms.lodgeLight=glow;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying float litRoom;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        // Glass is blue, slatted screens are cedar and the rendered walls are warm grey.
        bool glass=color.b>color.r+.025;
        float screen=smoothstep(.08,.15,color.r-color.g)*(1.-smoothstep(.29,.44,color.r));
        vec3 plaster=mix(vec3(.07,.19,.23),vec3(.87,.83,.69),smoothstep(.05,.34,color.g));
        vColor.rgb=glass?vec3(.098,.29,.38):mix(plaster,vec3(.67,.36,.14),screen);
        float floorNo=floor(position.y/3.55);
        litRoom=glass?.21+.76*step(.45,fract(floorNo*.691+position.z*.046)):0.;`);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying float litRoom; uniform float lodgeLight;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += litRoom*lodgeLight*vec3(1.,.56,.2);`);
  };
}

// The photographed facades share one material, also used by streamed town tiles.
export function paintLakefrontFacades(group) {
  const done = new Set();
  group.traverse(({ material }) => {
    if (!material || done.has(material)) return;
    done.add(material);
    if (material.userData.sourceImage==='terrain/facades.jpg') paintFacades(material);
    if (material.name==='松原湖岸 | 外壁・建具・屋根') paintLodges(material);
  });
}

export function addLakefrontBuildings(group, phone) {
  const parts = [], windows = [];
  const { slate, lead, fascia, sash, stone } = park.trim;
  const geometry = new BoxGeometry(1,1,1);
  const normals = geometry.attributes.normal;
  const colors = normals.clone();
  for (let i=0;i<colors.count;i++) {
    const light = .7 + .38*normals.getY(i) + .14*normals.getX(i);
    colors.setXYZ(i,light,light,light);
  }
  geometry.setAttribute('color',colors);
  const { panes, awnings } = park;
  let seed = 156;
  const random = () => (seed = Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  for (const mesh of group.getObjectsByProperty('isMesh',true)) {
    if (mesh.material?.userData.sourceImage !== 'terrain/facades.jpg') continue;
    for (const rows of streetFronts(mesh,phone ? 490 : 755).values()) {
      rows.sort((a,b)=>a.top-b.top);
      const { x,z,cos,sin,length } = rows[0];
      const distance=Math.hypot(x,z);
      const near = distance < (phone ? 325 : 490);
      const close = distance < (phone ? 230 : 320);
      const modern = length>14 || rows.length>2;
      const cap = rows.at(-1).top;
      const frontage=parkTone(x,z,[0,1,2,3,4]);
      const trim=modern?parkTone(x,z,park.walls):parkTone(x,z,park.roofs);
      const box = (along,y,out,w,h,d,color,list=parts,tilt=0) => {
        const c=Math.cos(tilt),s=Math.sin(tilt);
        const matrix = new Matrix4().set(
          cos*w,-sin*s*h,-sin*c*d,x+along*cos-out*sin,
          0,c*h,-s*d,y,
          sin*w,cos*s*h,cos*c*d,z+along*sin+out*cos,
          0,0,0,1);
        list.push({matrix,color});
      };
      // The foundation stripe extends into the DEM. Take its top as the
      // street level for doors, rain canopies and vending alcoves.
      if(near && rows[0].base>0 && length>5) {
        const floor=rows[0].base;
        const door=frontage===1 ? length*.57 : frontage===3 ? length-2.46 : Math.min(length*.47,2.46);
        box(door,floor+.92,.076,1.74,2.28,.17,slate);
        box(door,floor+1.12,.18,1.43,1.61,.1,0x5f8592);
        box(door,floor+1.04,.24,.082,1.91,.116,sash);
        const block=Math.floor(Math.abs(x*.89+z*1.3));
        if (!modern && block%3===0) {
          // Small shopfronts. Project fabric and a folded hem over the door.
          const tint=awnings[block%awnings.length];
          box(door,floor+2.52,.88,4.57,.105,1.92,tint,parts,.27);
          box(door,floor+2.16,1.795,4.57,.24,.07,tint);
          box(door,floor+2.07,1.84,4.58,.042,.03,stone);
        } else {
          box(door,floor+2.19,.66,3.55,.17,1.44,modern?lead:0x6e5a48);
          if (modern) {
            for (const dx of [-1.58,1.58]) box(door+dx,floor+.91,1.21,.16,2.4,.16,stone);
          }
        }
        if(length>11 && frontage!==3) {
          box(length-2,floor+.35,.55,1.21,1.06,.75,0xd3d5cc);
          box(length-2,floor+.45,.97,.91,.6,.11,lead);
        }
      }
      // Fascia and the dark underside project past the wall in profile.
      const eave=modern?.61:.62+frontage*.17;
      box(length/2,cap-.09,eave*.4,length+.45,.21,eave,slate);
      box(length/2,cap+.055,eave*.4,length+.46,.095,eave+.04,trim);
      if (modern) {
        // Parapets pick up a pale accent from the shared wall palette.
        box(length/2,cap+.22,-.08,length,.43,.24,parkTone(x,z,[fascia,...park.walls]));
        if (length>11 && frontage<3) {
          const at = length*(.24+.24*frontage);
          const span=3.3+1.24*frontage;
          box(at,cap+.85,-2.2,span,1.7,2.6,trim);
          box(at,cap+1.76,-2.2,span+.32,.15,2.84,lead);
          box(at,cap+.99,-.85,2.5,.74,.12,0x637075);
          if(frontage===0)box(at+2.6,cap+1.42,-1.6,.079,2.84,.079,lead);
        }
      }
      // Give the promenade a readable silhouette even from the chase boat.
      // Alternate striped valances and a pair of club pennants. Reuse the
      // window batch's opaque counterpart, including on small screens.
      if(near && length>8 && rows[0].base>0){
        const tint=parkTone(x,z,awnings);
        if(modern && length>15 && frontage>=3){
          for(const at of [1.2,length-3]){
            box(at,cap+1.66,-.24,.09,3.36,.09,lead);
            box(at+.79,cap+2.73,-.24,1.58,.93,.07,tint);
            box(at+.79,cap+2.62,-.19,1.59,.13,.06,stone);
          }
        }else if(!modern && (frontage===0 || frontage===2)){
          const y=rows[0].base+2.22;
          const w=Math.min(5,length*.46);
          box(length*.73,y,.64,w,.14,1.43,tint,parts,.18);
          box(length*.73,y-.19,1.31,w,.24,.09,tint);
          for(let i=-2;i<=2;i++)box(length*.73+i*w/5,y-.19,1.365,w*.088,.24,.045,stone);
        }
      }
      if (!near && !modern) continue;
      for (const {base,top,band,bays} of rows) {
        const h=top-base, unit=length/bays;
        const balcony = near && band===1 && h>2.1 && length>6.5 && base>3 && random()>.53;
        const industrial = band===2;
        if (modern || balcony) box(length/2,base+.1,.2,length,.2,.56,stone);
        if (near) box(.15,(base+top)/2,.11,.099,h,.112,lead);
        if (balcony) {
          box(length/2,base+.15,.5,length,.18,1.22,stone);
          box(length/2,base+.64,1.06,length,.83,.09,0x86a9b4);
          box(length/2,base+1.12,1.06,length,.1,.14,slate);
          if(close)for(let j=0;j<=bays*2;j++) box(j*unit*.5,base+.7,1.09,.09,.97,.14,slate);
        }
        const profiles = frontage===1 ? [[.5,.72]] : frontage===3 ? [[.5,.47]] :
          band===0 ? [[.33,.41],[.806,.16]] : [[.23,.34],[.77,.34]];
        const y=top-h*(industrial ? .29 : .47);
        const paneHeight=h*(industrial ? .24 : .46);
        for(let j=0;j<bays;j++) {
          for(const [center,width] of profiles) {
            const at=(j+center)*unit, w=width*unit;
            const lit=random()<.24;
            const color=panes[Math.floor(random()*panes.length)];
            box(at,y,.058,w,paneHeight,.105,color,lit?windows:parts);
            if (!close) continue;
            box(at,y+paneHeight*.5+.08,.155,w+.25,.14,.39,modern?stone:slate);
            box(at,y-paneHeight*.5,.088,w+.12,.1,.21,fascia);
            box(at,y,.127,.078,paneHeight,.063,modern?fascia:sash);
            if (!industrial && random()<.24) box(at+w*.28,y,.13,w*.4,paneHeight,.07,0xd8c7a8);
          }
        }
      }
    }
  }
  for (const list of [parts,windows]) {
    if (!list.length) continue;
    const lit = list===windows;
    const surface = new MeshBasicMaterial({ vertexColors:true });
    surface.name = lit ? 'Matsubara inhabited windows' : 'Matsubara architectural details';
    surface.userData.warmWindows = lit;
    addTerrainHaze('lake',surface);
    const building = new InstancedMesh(geometry,surface,list.length);
    building.name=surface.name;
    building.userData.omitReflection=!lit;
    const color = new Color();
    list.forEach(({matrix,color:tint},i)=>{
      building.setMatrixAt(i,matrix);
      building.setColorAt(i,color.setHex(tint));
    });
    group.add(building);
  }
}
