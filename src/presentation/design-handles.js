import { trainerSettings } from '../domain/trainer.js';

const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const icon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7-5 5 5 5m10-10 5 5-5 5M3 12h18"/></svg>';

// Handles live in screen space but drag along the projected design axis.
// Keep that axis fixed while the aircraft and the camera update.
export function designHandles(viewport,{select,update,remember,state}) {
  const lines=viewport.querySelector('.design-lines');
  const panel=viewport.parentElement.querySelector('.design-panel');
  const reading=document.createElement('div');
  reading.className='design-measure';
  reading.hidden=true;
  viewport.append(reading);
  let drag;
  function make(id,side=0,caption='') {
    const button=document.createElement('button');
    button.className=caption?'design-callout':'design-handle';
    button.setAttribute('aria-label',caption||trainerSettings[id].label+(['span','tail','joint','angle'].includes(id)?(side?' 右':' 左'):''));
    if(caption) button.textContent=caption;
    else button.innerHTML=icon;
    viewport.append(button);
    if(!caption) {
      button.onpointerdown=e=>{
        if(drag || !e.isPrimary || e.button!==0) return;
        button.setPointerCapture(e.pointerId);
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,axis:button.axis,value:state().draft[id]};
      };
      button.onpointermove=e=>{
        if(drag?.id!==e.pointerId) return;
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
        if(!drag.moved) {
          if(Math.hypot(dx,dy)<4) return;
          drag.moved=true;
          if(id!==state().key) select(id);
          remember();
          viewport.dataset.dragging=id;
        }
        const {x,y}=drag.axis;
        update(drag.value+(dx*x+dy*y)/(x*x+y*y));
        const balanced=id==='tailIncidence' && panel.querySelector('#trim-status').classList.contains('balanced');
        reading.textContent=(balanced?'✓ 釣り合い':trainerSettings[id].label)+'  '+panel.querySelector('output').textContent;
        reading.hidden=false;
        const bottom=panel.getBoundingClientRect().top;
        move(reading,clamp(e.clientX,89,viewport.clientWidth-89),
          clamp(e.clientY<170 ? e.clientY+60 : e.clientY-65,95,bottom-22));
      };
      button.onpointerup=e=>{
        if(drag?.id!==e.pointerId) return;
        if(!drag.moved) select(id);
      };
      button.onlostpointercapture=()=>{
        const moved=drag?.moved;
        drag=null;
        reading.hidden=true;
        delete viewport.dataset.dragging;
        if(moved) select(id);
      };
    }
    button.onclick=e=>{if(caption||!e.detail) select(id,!!caption);};
    return {id,side,button};
  }
  const body=make('seat',0,'胴体'),tail=make('tailIncidence',0,'尾翼');
  const handles=['span','joint','angle','tail'].flatMap(id=>[make(id),make(id,1)]);
  handles.push(make('seat'),make('mount'),make('boom'),make('incidence'),make('tailIncidence'));
  function move(el,x,y) {
    el.style.left=x+'px';
    el.style.top=y+'px';
  }
  return points=>{
    const {key,part,draft}=state();
    const w=viewport.clientWidth, bottom=panel.getBoundingClientRect().top;
    const top=viewport.querySelector('.design-metrics').getBoundingClientRect().bottom+4;
    const visible=p=>p.x>=0 && p.x<=w && p.y>=top-12 && p.y<=bottom;
    const paths=[];
    const showLabels=part==='wing' && !drag?.moved;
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
    if(active==='tailIncidence') {
      const [a,b]=points.chord, [front,back]=points.datum;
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
      let x,y;
      if(id==='angle'||id==='incidence'||id==='tailIncidence') {x=0;y=id==='angle'?-7:id==='tailIncidence'?-24:-60;}
      else if(pair.length===2) {
        const scale=2*draft[id];
        x=(p.x-pair[1-side].x)/scale;
        y=(p.y-pair[1-side].y)/scale;
      } else {
        const [a,b]=points.aft;
        x=b.x-a.x; y=b.y-a.y;
        if(id!=='boom') {
          const z=1.4/Math.max(.01,Math.hypot(x,y));
          x*=z; y*=z;
        }
      }
      if(Math.hypot(x,y)<.1) {x=1.5;y=0;}
      const factor=Math.max(1,({span:12,joint:2,tail:65,boom:75}[id]??1)/Math.hypot(x,y));
      x*=factor; y*=factor;
      button.axis={x,y};
      button.style.setProperty('--angle',Math.atan2(y,x)+'rad');
    }
  };
}
