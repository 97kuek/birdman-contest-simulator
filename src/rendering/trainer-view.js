import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import workshopSky from './workshop/foundry.hdr?url';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { trainerModel, sparZ, tailPoint } from './trainer-model.js';
import { loadVenueModel } from './authored-models.js';
import { phone } from './phone-profile.js';
import { createHangar } from './hangar.js';
import { wingRise } from '../domain/trainer.js';
import { wingBendShape } from '../domain/wing-structure.js';

export function hangarView(surface) {
  const scene = new T.Scene();
  scene.background=new T.Color(0xe0ecf1);
  scene.fog=new T.FogExp2(0x9daeb5,.010);
  const sun=new T.DirectionalLight(0xffe4b7,4.9);
  sun.position.set(-28,34,12);
  sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-22,right:22,bottom:-18,top:22,near:.1,far:85});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.setScalar(phone ? 1024 : 2048);
  sun.shadow.normalBias=.018;
  sun.shadow.bias=-.0003;
  const fill=new T.DirectionalLight(0xd2e6ff,.49);
  fill.position.set(3,2,6);
  const ambient=new T.HemisphereLight(0xe1efff,0xaa9988,1.25);
  scene.add(sun,fill,ambient);
  let dirty=true, ducts;
  const { bay,update } = createHangar(()=>{dirty=true;});

  bay.visible=false;
  scene.add(bay);
  new HDRLoader().load(workshopSky,texture=>{
    texture.mapping=T.EquirectangularReflectionMapping;
    scene.environment=texture;
    scene.environmentIntensity=.38;
    ambient.intensity=.64;
    dirty=true;
  });
  // Secondary props should never hold up the first selectable airframe.
  loadVenueModel('workshop').then(fixtures=>{
    ducts=fixtures.getObjectByName('Ventilation');
    fixtures.traverse(part=>{
      if (part.isMesh && (phone || part.parent.name==='Ventilation')) part.castShadow=false;
    });
    bay.add(fixtures);
    dirty=true;
  }).catch(error=>console.warn('Workshop detail unavailable',error));
  const camera=new T.PerspectiveCamera(38,1,.055,56000);
  scene.add(camera);
  const controls=new OrbitControls(camera,surface);
  controls.addEventListener('change',()=>{dirty=true;});
  controls.enablePan=false;
  controls.minDistance=2.4;
  controls.maxDistance=12.5;
  controls.minPolarAngle=1.19;
  controls.maxPolarAngle=Math.PI*.495;
  const build=trainerModel(), ray=new T.Raycaster();
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let transition;
  controls.addEventListener('start',()=>{transition=null;dirty=true;});
  let preview, profile, tip, focus, drawHandles, stamp, selected, dragStart, neutralZ, targets = [];
  function designer(input,draw,select) {
    drawHandles=draw;
    input.onpointerdown=e=>{ dragStart=e.isPrimary ? {x:e.clientX,y:e.clientY} : null; };
    input.onpointerup=e=>{
      if (transition || !dragStart || Math.hypot(e.clientX-dragStart.x,e.clientY-dragStart.y)>6) return;
      const rect=surface.getBoundingClientRect();
      const x=e.clientX-rect.left, y=e.clientY-rect.top;
      ray.setFromCamera({x:2*x/rect.width-1,y:1-2*y/rect.height},camera);
      for (const {object} of ray.intersectObject(preview)) {
        let hit=object;
        while (hit!==preview && hit.visible) hit=hit.parent;
        if (hit!==preview) continue;
        hit=object;
        while(hit.parent!==preview) hit=hit.parent;
        const key=hit.name==='main-wing'?(focus==='body'?'mount':'span'):
          hit.name==='horizontal-tail'?'tailIncidence':/boom|rudder|tail-linkage/.test(hit.name)?'boom':
          focus==='body'?'seat':'pilot';
        select(key,true);
        return;
      }
      // A thin wing or boom may only cover a few pixels at full span.
      let nearest=18, key;
      for (const [name,a,b] of targets) {
        const dx=b.x-a.x, dy=b.y-a.y;
        const f=T.MathUtils.clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
        const distance=Math.hypot(a.x+f*dx-x,a.y+f*dy-y);
        if (distance<nearest) { nearest=distance; key=name; }
      }
      if(key) select(key,true);
    };
    return (next,loads,part,reset,loaded)=>{
      dirty=true;
      profile=next;
      preview=build(profile);
      tip=loaded?loads.wing.leftTip:0;
      preview.userData.poseMechanisms({t:1,wing:loaded?loads.wing:{leftTip:0,rightTip:0}});
      focus=part;
      neutralZ=loads.margin*profile.chord/100;
      const pod=preview.getObjectByName('pilot-pod');
      pod.material.transparent=part==='body';
      pod.material.depthWrite=part!=='body';
      pod.material.opacity=part==='body'?.24:1;
      pod.castShadow=part!=='body';
      preview.getObjectByName('pilot').visible=part==='body';
      if(reset && stamp?.startsWith(part+'/')) stamp=null;
    };
  }

  function markers(w,h) {
    const { trainer:d,cg,boomDelta,wingAft,seatOffset }=profile;
    function project(x,y,z) {
      const p=new T.Vector3(x,y,z).applyMatrix4(preview.matrixWorld).project(camera);
      return {x:w*(1+p.x)/2,y:h*(1-p.y)/2};
    }
    const tips=f=>[-1,1].map(side=>{
      const x=side*d.span*f/2;
      return project(x,.555+wingRise(d,x)+tip*wingBendShape('ryukai',f),sparZ(f)+wingAft);
    });
    const tail=3.05+boomDelta-cg;
    const span=tips(1),joint=tips(d.joint/100),root=tips(0)[0];
    const stabilizer=[project(-d.tail/2,.72,tail),project(d.tail/2,.72,tail)];
    targets=[
      ['pilot',project(0,.18,-1-cg),project(0,.18,.67-cg)],
      ['tailIncidence',...stabilizer], ['boom',project(0,.25,.67-cg),project(0,.25,tail)],
      ...span.flatMap((end,i)=>[['span',root,joint[i]],['angle',joint[i],end]]),
    ];
    const f=.5, x=Math.sign(camera.position.x||-1)*d.tail*f/2;
    function sectionPoint(offset) {
      const [side,y,z]=tailPoint(d,x,.16*f*f+offset);
      return project(side,y,z+boomDelta-cg);
    }
    const chord=[-.5,.5].map(sign=>sectionPoint(sign*(.632-.251*f*f)));
    const datum=[-.52,.52].map(aft=>project(x,.721,3.045+.16*f*f+aft+boomDelta-cg));
    drawHandles({
      tailIncidence:[chord[0]],chord,datum,
      span,joint,angle:span,incidence:[project(0,.58,wingAft-.33)],
      seat:[project(0,focus==='body'?.28:.45,(focus==='body'?-.64+seatOffset:-1.05)-cg)],
      mount:[project(0,.565,.46+wingAft)],
      cg:project(0,.45,0), np:project(0,.45,neutralZ),
      boom:[project(0,.74,tail+.4)],
      tail:stabilizer,
      aft:[project(0,0,0),project(0,0,1)],
    });
  }

  function frame(model,editing,rect) {
    const w=surface.clientWidth,h=surface.clientHeight;
    if (!w||!h) return;
    const part=editing?focus:'setup';
    const bottom=rect.width>w*.78 || editing;
    const usableW=bottom?w:rect.left;
    const usableH=bottom?rect.top:h;
    const state=[part,w,h,Math.round(usableW),Math.round(usableH)].join('/');
    if (stamp!==state || selected!==model) {
      dirty=true;
      const animate=editing && model===selected && stamp && !stamp.startsWith(part+'/') && !reducedMotion.matches;
      const from=animate && {eye:camera.position.clone(),target:controls.target.clone(),fov:camera.fov};
      stamp=state;
      selected=model;
      const body=part==='body', tail=part==='tail', trim=part==='trim', close=body||tail||trim;
      const tall=usableH>usableW*1.04;
      controls.minPolarAngle=editing?1.10:1.19;
      const span=editing?28:model.userData.wingSpan??25.1;
      const direction=trim?[-1,.12,-.38]:body?[-1,.018,-.2]:tail?[-.75,.45,-1]:
        part==='setup'?[-.65,.145,-1]:tall?[-1,.49,-.54]:[-.25,.39,-1];
      const distance=trim?4.4:close?(body?3.8:5.2):editing?(tall?11:12.45):9.6;
      const width=trim?2.3:close?(tail?5.5:3.65):editing?span*(tall?.45:1.06):tall?6.3:13.4;
      camera.fov=2*Math.atan(Math.max(width*h/usableW,(trim?1.7:close?3:editing?span*.38:6.6)*h/usableH)
        / (2*distance))*180/Math.PI;
      controls.target.set(close?0:!editing?-.52:tall?-7.9:-3.45,trim?1.6:body?1.21:editing?1.55:1.65,trim?3.045+profile.boomDelta-profile.cg:body?.08-profile.cg:tail?2.2:.45);
      camera.position.set(...direction).setLength(distance).add(controls.target);
      camera.setViewOffset(w,h,(w-usableW)/2,(h-usableH)*.46-(editing?(w<680?45:29):0),w,h);
      camera.updateProjectionMatrix();
      controls.update();
      if (part==='wing') {
        // Frame both grips at maximum span. Keep the lens fixed during a
        // drag, so a change in span is not cancelled by an automatic zoom.
        camera.updateMatrixWorld(true);
        const spanEdge=[-14,14].map(x=>new T.Vector3(x,2.2,.36).project(camera).x);
        const fit=Math.max(...spanEdge.map(Math.abs))/(1-58/w);
        if(fit>1) {
          camera.fov=2*Math.atan(Math.tan(camera.fov*Math.PI/360)*fit)*180/Math.PI;
          camera.updateProjectionMatrix();
        }
      }
      transition=from && {from,eye:camera.position.clone(),target:controls.target.clone(),fov:camera.fov,start:performance.now()};

    } else if (part==='body' && !transition) {
      // Keep the airframe fixed as the loaded CG moves in body coordinates.
      const delta=.08-profile.cg-controls.target.z;
      camera.position.z+=delta;
      controls.target.z+=delta;
    }
    if (transition) {
      const {from,eye,target,fov,start}=transition;
      const t=Math.min(1,(performance.now()-start)/330);
      const eased=t*t*(3-2*t);
      camera.position.lerpVectors(from.eye,eye,eased);
      controls.target.lerpVectors(from.target,target,eased);
      camera.fov=T.MathUtils.lerp(from.fov,fov,eased);
      camera.updateProjectionMatrix();
      controls.update();
      dirty=true;
      if(t===1) transition=null;
    }
    const d=model.userData.trainer;
    const outside=d ? wingRise(d,5.4) : .062;
    update(1.34+outside+(editing?tip*wingBendShape('ryukai',10.8/d.span):0));

  }

  return {
    designer,
    invalidate() { dirty=true; },
    draw(current,editing,panel,render) {
      const model=editing?preview:current.model;
      if(!model) return;
      frame(model,editing,panel.rect);
      if(!dirty) return;
      // Cut through the near wing, never through the floor at the bottom
      // of a tall viewport. Both zoom and camera tilt affect the cutoff.
      const edge = new T.Vector3(0,-1,0).unproject(camera).sub(camera.position);
      const depth = edge.dot(camera.getWorldDirection(new T.Vector3()));
      const floorLimit = camera.position.y*depth/Math.max(.00001,-edge.y);
      const near=editing && focus==='body' && !transition
        ? Math.max(.055,Math.min(floorLimit*.95,camera.position.distanceTo(controls.target)-1.25)) : .055;
      if(camera.near!==near) {
        camera.near=near;
        camera.updateProjectionMatrix();
      }
      const parent=model.parent;
      const pilot=model.getObjectByName('pilot');
      const visible=pilot.visible;
      pilot.visible=editing && focus==='body';
      if(!editing && current.session.aircraftId!=='ren') model.userData.poseMechanisms({t:1,wing:{leftTip:0,rightTip:0}});
      // Don't let the overhead ducts fill the view while orbiting near the roof.
      if (ducts) ducts.visible=!(editing && camera.position.y>4.8) && Math.hypot(Math.abs(camera.position.x)-13,camera.position.y-6.29)>2.3;
      bay.visible=true;
      bay.add(model);
      model.position.y=.865;
      const target=editing?panel.input:surface;
      if (controls.domElement!==target) {
        controls.disconnect();
        controls.connect(target);
      }
      try {
        bay.updateMatrixWorld(true);
        camera.updateMatrixWorld(true);
        if(editing) {
          panel.input.parentElement.classList.toggle('focusing',!!transition);
          if(!transition) markers(surface.clientWidth,surface.clientHeight);
        }
        render(camera,scene);
        dirty=false;
      } finally {
        model.position.y=0;
        pilot.visible=visible;
        if (!editing) model.userData.poseMechanisms(current.session.onDeck);
        model.removeFromParent();
        parent?.add(model);
        bay.visible=false;
      }
    },
  };
}
