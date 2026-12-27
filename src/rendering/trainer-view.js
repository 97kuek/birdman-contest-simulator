import { isPowered } from '../domain/aircraft-kind.js';
import { bindWorkbenches } from './workshop/clearance.js';
import { workshopTeam } from './workshop/inspection.js';
import * as T from 'three';
import { crewStyle } from './crew-style.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import workshopSky from './workshop/foundry.hdr?url';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { trainerModel, sparZ, tailPoint } from './trainer-model.js';
import { loadVenueModel } from './authored-models.js';
import { phone } from './phone-profile.js';
import { createHangar } from './hangar.js';
import { WEATHER } from '../domain/weather-profiles.js';
import { sceneAssetUrl } from './asset-url.js';
import { wingRise, wingSection } from '../domain/trainer.js';
import { wingBendShape } from '../domain/wing-structure.js';
import { wingOverview } from './wing-overview.js';

export function hangarView(surface) {
  const scene = new T.Scene();
  scene.background=new T.Color(0xe0ecf1);
  scene.fog=new T.FogExp2(0xc3eaf3,.014);
  const sun=new T.DirectionalLight(0xffedcf,5.15);
  sun.position.set(-13,24,29);
  sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-22,right:22,bottom:-18,top:22,near:.1,far:85});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.setScalar(phone ? 1024 : 2048);
  // An orbit changes the eye, not the sunlight. Cache the depth pass
  // between poses, with a lower cadence for phone inspection animations.
  sun.shadow.autoUpdate=false;
  let shadowTime=-Infinity, shadowRevision, shadowModel, shadowCutaway, shadowPose=false;
  sun.shadow.normalBias=.018;
  sun.shadow.bias=-.0003;
  const fill=new T.DirectionalLight(0xd2e6ff,.49);
  fill.position.set(-4,5,-6);
  const ambient=new T.HemisphereLight(0xe1f8ff,0xffebd7,1.25);
  scene.add(sun,fill,ambient);
  let dirty=true, ducts;
  let lighting;
  const { bay,glass,view,setWeather,breeze,update } = createHangar(()=>{dirty=true;});

  const inspectTeam=workshopTeam(bay,phone);
  bay.visible=false;
  scene.add(bay);
  const skyLoader=new HDRLoader();
  function illuminate(texture) {
    texture.mapping=T.EquirectangularReflectionMapping;
    scene.environment=texture;
    scene.environmentIntensity=.38;
    ambient.intensity=.64;
    lighting=undefined;
    dirty=true;
  }
  if (phone) skyLoader.load(sceneAssetUrl('models/workshop-mobile.hdr'),illuminate,undefined,
    ()=>skyLoader.load(workshopSky,illuminate));
  else skyLoader.load(workshopSky,illuminate);
  // Secondary props should never hold up the first selectable airframe.
  loadVenueModel('workshop').then(fixtures=>{
    ducts=fixtures.getObjectByName('Ventilation');
    fixtures.traverse(part=>{
      if (part.isMesh && (phone || part.parent.name==='Ventilation')) part.castShadow=false;
    });
    bindWorkbenches(fixtures,view,phone);
    bay.add(fixtures);
    sun.shadow.needsUpdate=true;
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
  const ray=new T.Raycaster();
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let transition, geometryRevision=0;
  controls.addEventListener('start',()=>{transition=null;dirty=true;});
  let build, preview, profile, tip, focus, drawHandles, stamp, selected, neutralZ, pending, targets = [];
  function pick({x,y},key,part) {
    const w=surface.clientWidth,h=surface.clientHeight;
    ray.setFromCamera({x:2*x/w-1,y:1-2*y/h},camera);
    let mesh;
    const forward=camera.getWorldDirection(new T.Vector3());
    ray.near=camera.near/Math.max(.001,ray.ray.direction.dot(forward));
    for (const {object} of ray.intersectObject(preview)) {
      let hit=object;
      while (hit!==preview && hit.visible) hit=hit.parent;
      if (hit!==preview) continue;
      hit=object;
      while(hit.parent!==preview) hit=hit.parent;
      mesh=hit.name==='main-wing'?'wing':/horizontal-tail|rudder|tail-linkage/.test(hit.name)?'tail':
        /boom/.test(hit.name)?'boom':'body';
      break;
    }
    // Use the visible mesh where possible, with a finger-width pick area
    // around projected spars and the boom for the distant wing.
    let nearest=mesh?Infinity:20, region=mesh, side=0;
    for (const [name,a,b,index] of targets) {
      if(mesh && name!==mesh)continue;
      const dx=b.x-a.x,dy=b.y-a.y;
      const f=T.MathUtils.clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
      const distance=Math.hypot(a.x+f*dx-x,a.y+f*dy-y);
      if(distance<nearest){nearest=distance;region=name;side=index??0;}
    }
    if(!region)return;
    if(region==='wing' && part==='body')return {id:'mount',direct:true,side};
    if(region==='wing')return {id:part==='wing'?key:'span',direct:part==='wing',side};
    if(region==='body')return {id:'seat',direct:part==='body',side};
    return {id:'tailIncidence',direct:focus==='trim',side};
  }
  function rotate(dx,dy) {
    const offset=camera.position.clone().sub(controls.target);
    const polar=new T.Spherical().setFromVector3(offset);
    polar.theta-=dx*.006;
    polar.phi=T.MathUtils.clamp(polar.phi-dy*.005,controls.minPolarAngle,controls.maxPolarAngle);
    camera.position.copy(controls.target).add(offset.setFromSpherical(polar));
    controls.update();
    dirty=true;
  }
  function zoom(factor,from,to) {
    // Zoom the lens about the pinch centre. Keep the camera inside its
    // inspection area even when the user wants a very close look.
    const w=surface.clientWidth,h=surface.clientHeight;
    const next=T.MathUtils.clamp(camera.zoom*factor,1,4);
    const ratio=next/camera.zoom;
    const x=(camera.view.offsetX+from.x-w*.5)*ratio+w*.5-to.x;
    const y=(camera.view.offsetY+from.y-h*.5)*ratio+h*.5-to.y;
    camera.zoom=next;
    const limit=(size,origin,value)=>origin+T.MathUtils.clamp(value-origin,-(next-1)*size/2,(next-1)*size/2);
    camera.setViewOffset(w,h,limit(w,baseX,x),limit(h,baseY,y),w,h);
    dirty=true;
  }
  let baseX,baseY,previous,balanced,flexion,loadedBefore;
  function designer(draw) {
    drawHandles=draw;
    draw.bindCamera({pick,rotate,zoom});
    return (next,loads,part,reset,loaded,context={})=>{
      dirty=true;
      // Pointer input can outpace the GPU. Loft only the last wing of each frame.
      pending={next,loads,part,loaded,context};
      if(reset && stamp?.startsWith(part+'/')) stamp=null;
    };
  }
  function rebuild({next,loads,part,loaded,context}) {
    previous=context.previous;
    balanced=context.balanced;
    profile=next;
    geometryRevision++;
    const model=(build ??= trainerModel())(profile);
    if(preview!==model) crewStyle?.dressPilot(model,'custom');
    preview=model;
    const target=loaded?loads.wing.leftTip:0;
    flexion=tip!=null && loadedBefore!==loaded && !reducedMotion.matches ?
      {from:tip,to:target,start:performance.now()} : null;
    loadedBefore=loaded;
    if(!flexion) {
      tip=target;
      preview.userData.poseMechanisms({t:1,wing:loaded?loads.wing:{leftTip:0,rightTip:0}});
    }
    focus=part;
    neutralZ=loads.margin*profile.chord/100;
    const pod=preview.getObjectByName('pilot-pod');
    // Only the preview owns these materials. Light the chosen surface
    // without replacing the player's paint or changing the flight model.
    const wing=preview.getObjectByName('main-wing').children[0];
    const tail=preview.getObjectByName('horizontal-tail');
    const boom=preview.getObjectByName('tail-boom');
    const aft=part==='tail'||part==='trim';
    for (const [mesh,active] of [[wing,!aft && part!=='body'],[tail,aft],[pod,part==='body'],[boom,part==='tail']]) {
      if(mesh!==boom)mesh.material.color.setScalar(active?1:.62);
      mesh.material.emissive?.setHex(active ? 0x28494c : 0);
    }
    pod.material.transparent=part==='body';
    pod.material.depthWrite=part!=='body';
    pod.material.opacity=part==='body'?.24:1;
    pod.castShadow=part!=='body';
    preview.getObjectByName('pilot').visible=part==='body';
  }

  function markers(w,h) {
    const { trainer:d,cg,boomDelta,wingAft,seatOffset }=profile;
    // Project handles before the renderer updates the rest of the workshop.
    preview.updateWorldMatrix(true,false);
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
      ['body',project(0,.3,-1.5-cg),project(0,.35,1.3-cg)],
      ['boom',project(0,.48,1.3-cg),project(0,.68,tail)],
      ...stabilizer.map((end,i)=>['tail',project(0,.72,tail),end,i]),
      ...span.flatMap((end,i)=>[['wing',root,joint[i],i],['wing',joint[i],end,i]]),
    ];
    const f=.5, x=Math.sign(camera.position.x||-1)*d.tail*f/2;
    function sectionPoint(offset) {
      const [side,y,z]=tailPoint(d,x,.16*f*f+offset);
      return project(side,y,z+boomDelta-cg);
    }
    const chord=[-.5,.5].map(sign=>sectionPoint(sign*(.632-.251*f*f)));
    const datum=[-.52,.52].map(aft=>project(x,.721,3.045+.16*f*f+aft+boomDelta-cg));
    const rootAngle=d.incidence*Math.PI/180;
    const level=[-.326,.605].map(z=>project(-.55,.555,wingAft+z));
    const section=[-.326,.605].map(z=>project(-.55,.555-z*Math.sin(rootAngle),wingAft+z*Math.cos(rootAngle)));
    if(focus==='section') targets.unshift(['wing',...section,0]);
    const unloaded=project(-d.span/2,.555+wingRise(d,d.span/2),sparZ(1)+wingAft);
    // Project the former outline in the same fuselage frame as the new wing.
    // This is a line drawing, so no duplicate meshes or shadow passes.
    let outline;
    if (previous && (focus==='wing'||focus==='bend') &&
        ['span','joint','angle','incidence'].some(k=>previous[k]!==d[k])) {
      const edge=(f,u)=>{
        const x=f*previous.span/2;
        const {dy,dz}=wingSection(previous,Math.abs(f),u,0);
        return project(x,.555+wingRise(previous,x)+dy+tip*wingBendShape('ryukai',Math.abs(f)),
          sparZ(Math.abs(f))+previous.mount/1000-cg+dz);
      };
      const stations=[-1,-previous.joint/100,0,previous.joint/100,1];
      outline=stations.map(f=>edge(f,0)).concat(stations.reverse().map(f=>edge(f,1)));
    }
    drawHandles({
      outline,wingLabels:tips(.57),
      tailIncidence:[chord[0]],chord,datum,
      span,joint,angle:span,incidence:[section[0]],section,level,
      dihedral:[joint[0],project(-d.span/2,.555,sparZ(1)+wingAft),span[0]],
      wall:[span[0]],
      bend:[root,project(-d.span*d.joint/200,.555,sparZ(d.joint/100)+wingAft),unloaded,span[0]],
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
      const reveal=!editing && selected!==model && !reducedMotion.matches;
      let from=animate && {eye:camera.position.clone(),target:controls.target.clone(),fov:camera.getEffectiveFOV(),
        x:camera.view.offsetX,y:camera.view.offsetY};
      stamp=state;
      selected=model;
      const body=part==='body', tail=part==='tail', trim=part==='trim', section=part==='section', bend=part==='bend';
      const plan=editing && w<h && part==='wing';
      camera.zoom=1;
      controls.maxDistance=plan?60:12.5;
      controls.minPolarAngle=plan?.08:editing?.49:1.19;
      controls.maxPolarAngle=plan?.92:Math.PI*.495;
      if (!editing && bottom && w<h && w<=820) {
        // Enter the workshop at bench height. Show the team beside the
        // cockpit; the designer still gets a full-span overview.
        controls.minPolarAngle=1.08;
        controls.target.set(-1.68,1.39,-.46);
        camera.position.set(-8.85,3.15,-5.15);
        const width=7.25;
        camera.fov=2*Math.atan(Math.max(width*h/w,5.9*h/usableH)/(2*camera.position.distanceTo(controls.target)))*180/Math.PI;
        camera.setViewOffset(w,h,0,(h-usableH)/2-34,w,h);
        camera.updateProjectionMatrix();
      } else if (part==='wing' || (!editing && bottom && w<=820)) {
        wingOverview(camera,controls.target,editing?28:model.userData.wingSpan??26.2,w,h,usableH,editing,
          editing?drawHandles.topInset():0);
      } else {
        const [direction,distance,width,height,target]=
          bend ? [[-.08,.15,-1],10.6,12.8,5.5,[-8.6,2.3,0]]:
          section ? [[-1,.065,-.06],2.6,2.05,1.6,[0,1.4,.13]]:
          trim ? [[-1,.12,-.38],4.4,2.3,1.7,[0,1.6,3.045+profile.boomDelta-profile.cg]]:
          body ? [[-1,.018,-.2],3.8,3.65,3,[0,1.21,.08-profile.cg]]:
          tail ? [[-.75,.45,-1],5.2,5.5,3,[0,1.55,2.2]]:
          [[-.65,.096,-1],9.6,12.6,6.6,[-.52,1.72,.45]];
        camera.fov=2*Math.atan(Math.max(width*h/usableW,height*h/usableH)/(2*distance))*180/Math.PI;
        controls.target.set(...target);
        camera.position.set(...direction).setLength(distance).add(controls.target);
        camera.setViewOffset(w,h,(w-usableW)/2,(h-usableH)*.46-(editing?(w<680?45:29):0),w,h);
        camera.updateProjectionMatrix();
      }
      baseX=camera.view.offsetX;
      baseY=camera.view.offsetY;
      controls.update();
      if (reveal) {
        // Begin a little wider than the measured wing envelope. The orbit
        // controller cancels this approach as soon as a finger touches it.
        const target=controls.target.clone();
        const eye=camera.position.clone().sub(target).applyAxisAngle(camera.up,w<h?.014:.049).add(target);
        from={eye,target,fov:2*Math.atan(Math.tan(camera.fov*Math.PI/360)*1.085)*180/Math.PI};
      }
      transition=from && {from,eye:camera.position.clone(),target:controls.target.clone(),fov:camera.fov,
        duration:reveal?980:330,start:performance.now()};

    } else if (part==='body' && !transition) {
      // Keep the airframe fixed as the loaded CG moves in body coordinates.
      const delta=.08-profile.cg-controls.target.z;
      camera.position.z+=delta;
      controls.target.z+=delta;
    }
    if (transition) {
      const {from,eye,target,fov,start}=transition;
      const t=Math.min(1,(performance.now()-start)/transition.duration);
      const eased=t*t*(3-2*t);
      camera.position.lerpVectors(from.eye,eye,eased);
      controls.target.lerpVectors(from.target,target,eased);
      camera.fov=T.MathUtils.lerp(from.fov,fov,eased);
      if(from.x!=null) {
        camera.view.offsetX=T.MathUtils.lerp(from.x,baseX,eased);
        camera.view.offsetY=T.MathUtils.lerp(from.y,baseY,eased);
      }
      camera.updateProjectionMatrix();
      camera.lookAt(controls.target);
      dirty=true;
      if(t===1) transition=null;
    }

  }

  return {
    designer,
    invalidate() { dirty=true;sun.shadow.needsUpdate=true; },
    draw(current,editing,panel,render) {
      if(editing && pending) {
        rebuild(pending);
        pending=null;
      }
      const now=performance.now();
      if (editing && flexion) {
        const t=Math.min(1,(now-flexion.start)/310);
        tip=T.MathUtils.lerp(flexion.from,flexion.to,t*t*(3-2*t));
        preview.userData.poseMechanisms({t:1,wing:{leftTip:tip,rightTip:tip}});
        if (t===1) flexion=null;
        geometryRevision++;
        dirty=true;
      }
      const model=editing?preview:current.model;
      if(!model) return;
      const weather=WEATHER[current.session.weather];
      const light=weather?.rain?'rain':weather?.period??'day';
      if(light!==lighting){
        const night=light==='night',rain=light==='rain';
        sun.intensity=night?.09:rain?.62:3.8;
        scene.fog.color.setHex(night?0x162c51:rain?0x98b5ce:0xbce4f3);
        sun.color.setHex(night?0x90aff4:rain?0xe0edff:0xffedcf);
        fill.color.setHex(night?0xffdeb6:0xd2e6ff);
        fill.intensity=night?1.12:rain?1.23:1.16;
        ambient.intensity=(scene.environment ? 1.01 : 1.48)+(rain?.22:0);
        scene.environmentIntensity=night?.28:rain?.40:.48;
        glass.color.setRGB(...(night?[.045,.084,.18]:rain?[.56,.72,.86]:[1.21,1.41,1.51]));
        if(light==='sunset'||light==='dawn'){
          const dusk=light==='sunset';
          glass.color.setHex(dusk?0xffb589:0xffe3db);
          sun.color.setHex(dusk?0xffb16c:0xffd7a9);
          sun.intensity=dusk?2.65:2.95;
          scene.fog.color.setHex(dusk?0xf0ab99:0xc8dfed);
          fill.color.setHex(dusk?0xf4d3ed:0xe2f3ff);
        }
        setWeather(night,rain,light);
        lighting=light;
        dirty=true;
      }
      frame(model,editing,panel.rect);
      if(inspectTeam(current,editing,reducedMotion.matches,now,editing?{profile,focus,balanced,tip}:null)){
        shadowPose=true;
        dirty=true;
      }
      if(shadowPose && (!phone || now-shadowTime>=66))dirty=true;
      if(!dirty) return;
      // Cut through the near wing, never through the floor at the bottom
      // of a tall viewport. Both zoom and camera tilt affect the cutoff.
      const edge = new T.Vector3(0,-1,0).unproject(camera).sub(camera.position);
      const depth = edge.dot(camera.getWorldDirection(new T.Vector3()));
      const floorLimit = camera.position.y*depth/Math.max(.00001,-edge.y);
      const near=editing && (focus==='body'||focus==='section') && !transition
        ? Math.max(.055,Math.min(floorLimit*.95,camera.position.distanceTo(controls.target)-(focus==='body'?1.25:.55))) : .055;
      if(camera.near!==near) {
        camera.near=near;
        camera.updateProjectionMatrix();
      }
      const parent=model.parent;
      const pilot=model.getObjectByName('pilot');
      const visible=pilot.visible;
      pilot.visible=editing && focus==='body';
      if(!editing && !isPowered(current.session.aircraftId)) model.userData.poseMechanisms({t:1,wing:{leftTip:0,rightTip:0}});
      // Don't let the overhead ducts fill the view while orbiting near the roof.
      if (ducts) ducts.visible=camera.position.y<=4.8 && Math.hypot(Math.abs(camera.position.x)-13,camera.position.y-6.29)>2.3;
      if(!reducedMotion.matches)breeze(now*.001);
      if(view.update(camera.position,controls.target))sun.shadow.needsUpdate=true;
      bay.visible=true;
      bay.add(model);
      model.position.y=model.userData.rollingClearance ?? .865;
      controls.enabled=!editing;
      try {
        update(model,editing?geometryRevision:null);
        camera.updateMatrixWorld(true);
        if(editing) {
          panel.input.parentElement.classList.toggle('focusing',!!transition);
          if(!transition) markers(surface.clientWidth,surface.clientHeight);
        }
        // In the roof cutaway only the last few metres are indoor air.
        // Preserve the same haze as a close view of the workbench.
        const height=camera.position.y;
        scene.fog.density=editing?.014*Math.min(1,7/height):.014;
        const cutaway=editing && height>6.5;
        if (sun.shadow.needsUpdate || shadowModel!==model || shadowRevision!==geometryRevision ||
            shadowCutaway!==cutaway || (shadowPose && (!phone || now-shadowTime>=66))) {
          sun.shadow.needsUpdate=true;
          shadowModel=model;
          shadowRevision=geometryRevision;
          shadowCutaway=cutaway;
          shadowTime=now;
          shadowPose=false;
        }
        render(camera,scene,cutaway);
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
