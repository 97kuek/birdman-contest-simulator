import { designAxis, designGesture } from './design-gesture.js';
import { trainerSettings } from '../domain/trainer.js';

const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const icon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7-5 5 5 5m10-10 5 5-5 5M3 12h18"/></svg>';

// Handles live in screen space but drag along the projected design axis.
// Keep that axis fixed while the aircraft and the camera update.
export function designHandles(viewport,{select,update,commit,restore,state}) {
  const lines=viewport.querySelector('.design-lines');
  const metrics=viewport.querySelector('.design-metrics');
  const panel=viewport.parentElement.querySelector('.design-panel');
  const reading=document.createElement('div');
  reading.className='design-measure';
  reading.hidden=true;
  viewport.append(reading);
  let drag,points,camera;
  const overview=viewport.querySelector('#design-overview');
  function movedCamera() {
    viewport.dataset.orbit='true';
    overview.hidden=false;
  }
  function finish(cancel) {
    reading.hidden=true;
    delete viewport.dataset.dragging;
    const {original,previous,id}=drag;
    drag=null;
    if(cancel)restore(original,previous);
    else {
      commit(original,id);
      draw(points);
    }
  }
  const gesture=designGesture({
    tap:({id,axis})=>select(id,!axis),
    begin(hit){
      const {key,draft}=state();
      drag={id:hit.id,original:draft,previous:key,origin:points[hit.id]};
      if(hit.id!==key)select(hit.id);
      viewport.dataset.dragging=hit.id;
    },
    edit(delta,p){
      const {id,original}=drag;
      update(original[id]+delta);
      const balanced=id==='tailIncidence' && panel.querySelector('#trim-status').classList.contains('balanced');
      reading.textContent=(balanced?'✓ 釣り合い':trainerSettings[id].label)+'  '+panel.querySelector('output').textContent;
      reading.hidden=false;
      const bottom=panel.getBoundingClientRect().top;
      move(reading,clamp(p.x,reading.offsetWidth/2+6,viewport.clientWidth-reading.offsetWidth/2-6),
        clamp(p.y<170?p.y+64:p.y-68,81,bottom-23));
    },
    end:()=>finish(false),
    cancel:()=>finish(true),
    rotate(dx,dy){camera.rotate(dx,dy);movedCamera();},
    zoom(factor,from,to){camera.zoom(factor,from,to);movedCamera();},
  });
  const pointer=e=>({x:e.clientX,y:e.clientY,time:e.timeStamp});
  viewport.addEventListener('pointerdown',e=>{
    if(!camera || !points || e.button!==0 || viewport.classList.contains('focusing'))return;
    const handle=e.target.closest('.design-handle');
    if(!handle && !e.target.matches('.design-touch'))return;
    const {key,part,draft}=state();
    const p=pointer(e);
    const hit=handle ? {id:handle.dataset.key,axis:handle.axis} : camera.pick(p,key,part);
    if(hit?.direct)hit.axis=designAxis(hit.id,hit.side,points,draft);
    e.target.setPointerCapture(e.pointerId);
    if(hit?.axis)hit.precise=true;
    gesture.down(e.pointerId,p,hit);
  });
  viewport.onpointermove=e=>gesture.move(e.pointerId,pointer(e));
  viewport.onpointerup=e=>gesture.up(e.pointerId);
  viewport.onpointercancel=viewport.onlostpointercapture=e=>gesture.up(e.pointerId,true);
  viewport.addEventListener('wheel',e=>{
    if(!camera||viewport.classList.contains('focusing'))return;
    e.preventDefault();
    camera.zoom(Math.exp(-clamp(e.deltaY,-140,140)*.002),pointer(e),pointer(e));
    movedCamera();
  },{passive:false});
  function make(id,side=0,caption='') {
    const button=document.createElement('button');
    button.className=caption?'design-callout':'design-handle';
    button.setAttribute('aria-label',caption||trainerSettings[id].label+(['span','tail','joint','angle'].includes(id)?(side?' 右':' 左'):''));
    if(caption) button.textContent=caption;
    else button.innerHTML=icon;
    viewport.append(button);
    button.dataset.key=id;
    button.onclick=e=>{if(caption||!e.detail) select(id,!!caption);};
    return {id,side,button};
  }
  const body=make('seat',0,'胴体'),tail=make('tailIncidence',0,'尾翼');
  const handles=['span','joint','angle','tail'].flatMap(id=>[make(id),make(id,1)]);
  handles.push(make('seat'),make('mount'),make('boom'),make('incidence'),make('tailIncidence'),make('wall'));
  function move(el,x,y) {
    el.style.left=x+'px';
    el.style.top=y+'px';
  }
  function draw(projected) {
    points=projected;
    const {key,part,draft}=state();
    const w=viewport.clientWidth, bottom=panel.getBoundingClientRect().top;
    const top=metrics.getBoundingClientRect().bottom+4;
    const visible=p=>p.x>=0 && p.x<=w && p.y>=top-12 && p.y<=bottom;
    const paths=[];
    if(points.outline) paths.push('<path class="old-wing" d="M'+points.outline.map(p=>p.x+' '+p.y).join(' L')+' Z"/>');
    if(key==='span') {
      const [a,b]=points.span, length=Math.hypot(a.x-b.x,a.y-b.y);
      if(length>100) {
        const dx=(b.y-a.y)*34/length,dy=-(b.x-a.x)*34/length;
        paths.push(`<path class="wing-rule" d="M${a.x} ${a.y}l${dx} ${dy}L${b.x+dx} ${b.y+dy}L${b.x} ${b.y}"/>`);
      }
    }
    const showLabels=key==='span' && !drag;
    const right=points.aft[1].x>=points.aft[0].x?1:-1;
    for (const tag of [body,tail]) {
      const p=points[tag===body?'seat':'boom'][0], sign=tag===body?-1:1;
      tag.button.hidden=!showLabels||!visible(p);
      if(tag.button.hidden) continue;
      const x=clamp(p.x+sign*right*Math.min(64,w*.11),42,w-42);
      const y=clamp(p.y-sign*(bottom-top<215?36:64),top+18,bottom-22);
      move(tag.button,x,y);
      paths.push(`<path d="M${p.x} ${p.y} L${x} ${y}"/><circle cx="${p.x}" cy="${p.y}" r="3"/>`);
    }
    for(const name of ['cg','np']) {
      const pin=viewport.querySelector('#'+name+'-pin');
      const p=points[name],sign=name==='cg'?-1:1;
      pin.hidden=part!=='body'||!visible(p);
      if(pin.hidden) continue;
      pin.textContent=name==='cg'?'重心':'中立点';
      const x=clamp(p.x+sign*right*58,34,w-34);
      const y=clamp(p.y-sign*65,top+13,bottom-18);
      move(pin,x,y);
      paths.push(`<path class="${name}" d="M${p.x} ${p.y} L${x} ${y}"/><circle class="${name}" cx="${p.x}" cy="${p.y}" r="3"/>`);
    }
    const active=key==='designSpeed'?'tailIncidence':key;
    if(drag && ['span','joint','tail','boom'].includes(key)) {
      drag.origin.forEach((a,i)=>{
        const b=points[key][i];
        if(visible(a)&&Math.hypot(a.x-b.x,a.y-b.y)>12) {
          paths.push(`<path class="design-motion" d="M${a.x} ${a.y} L${b.x} ${b.y}"/>
            <circle class="design-origin" cx="${a.x}" cy="${a.y}" r="4"/>`);
        }
      });
    }
    if(['angle','joint','wall'].includes(key)) {
      const line=key==='wall'?points.bend:points.dihedral;
      const start=line[0],end=line.at(-2),rise=line.at(-1);
      paths.push(`<path class="tail-datum" d="M${line.slice(0,-1).map(p=>p.x+' '+p.y).join(' L')}"/>
        <path class="tail-chord" d="M${end.x} ${end.y} L${rise.x} ${rise.y}"/>
        <circle cx="${start.x}" cy="${start.y}" r="3"/>`);
    }
    if(active==='tailIncidence'||active==='incidence') {
      const [a,b]=active==='incidence'?points.section:points.chord;
      const [front,back]=active==='incidence'?points.level:points.datum;
      paths.push(`<path class="tail-datum" d="M${front.x} ${front.y} L${back.x} ${back.y}"/>
        <path class="tail-chord" d="M${a.x} ${a.y} L${b.x} ${b.y}"/>
        <circle cx="${b.x}" cy="${b.y}" r="3"/>`);
    }
    lines.innerHTML=paths.join('');
    for(const {id,button,side} of handles) {
      const pair=points[id],p=pair[side];
      const secondary=(part==='body' && ['seat','mount'].includes(id)) || (part==='tail' && active!=='tailIncidence' && ['boom','tail'].includes(id));
      button.hidden=(id!==active&&!secondary)||!visible(p);
      if (button.hidden) continue;
      button.classList.toggle('active',id===active);
      move(button,clamp(p.x,23,w-23),clamp(p.y,top+20,bottom-21));
      const {x,y}=button.axis=designAxis(id,side,points,draft);
      button.style.setProperty('--angle',Math.atan2(y,x)+'rad');
    }
  }
  draw.bindCamera=api=>{camera=api;};
  draw.topInset=()=>metrics.getBoundingClientRect().top+40;
  draw.clear=gesture.clear;
  return draw;
}
