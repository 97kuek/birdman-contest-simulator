// Project a finger movement onto the model axis at the start of the drag.
// A minimum throw keeps the far wing and the millimetre controls usable.
export function designAxis(id,side,points,draft) {
  const pair=points[id];
  let x,y;
  if (['angle','incidence','tailIncidence','wall'].includes(id)) {
    x=0;
    y=({angle:-7,incidence:-60,tailIncidence:-24,wall:180})[id];
  } else if (pair.length===2) {
    const scale=2*draft[id];
    x=(pair[side].x-pair[1-side].x)/scale;
    y=(pair[side].y-pair[1-side].y)/scale;
  } else {
    const [a,b]=points.aft;
    x=b.x-a.x; y=b.y-a.y;
    if(id!=='boom') {
      const scale=1.4/Math.max(.01,Math.hypot(x,y));
      x*=scale; y*=scale;
    }
  }
  if(Math.hypot(x,y)<.1) {x=1.5;y=0;}
  const scale=Math.max(1,({span:14,joint:2,tail:78,boom:92}[id]??1)/Math.hypot(x,y));
  return {x:x*scale,y:y*scale};
}

export function alongAxis({x,y},dx,dy) {
  return (dx*x+dy*y)/(x*x+y*y);
}

// Use physical screen travel, independent of camera distance. At the
// start of a pull the first few millimetres are for fine positioning.
export function precisionDrag(axis, delta, key, speed) {
  const pixels=Math.hypot(axis.x,axis.y);
  const minTravel={span:32, angle:13, joint:3.5, wall:265, tail:145, boom:168,
    seat:2.5,mount:2.5,tailIncidence:42,incidence:90}[key]??0;
  const fast=Math.min(1,Math.max(0,(speed-.08)/.56));
  return delta*Math.min(1,pixels/minTravel)*(.40+.60*fast);
}

// Two fingers own the whole gesture until both lift. In particular the
// remaining finger must not become a new handle or tap after a pinch.
export function designGesture(actions) {
  const fingers=new Map();
  let start,mode;
  function pinch() {
    const [a,b]=fingers.values();
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(10,Math.hypot(a.x-b.x,a.y-b.y))};
  }
  function down(id,p,hit) {
    fingers.set(id,p);
    if(fingers.size===1) {
      mode='pending';
      start={...p,hit};
    } else if (fingers.size===2) {
      if(mode==='edit') actions.cancel();
      mode='pinch';
    }
  }
  function move(id,p) {
    if(!fingers.has(id))return;
    const old=fingers.get(id);
    const before=fingers.size===2 && pinch();
    fingers.set(id,p);
    if(mode==='pinch'){
      if(before){
        const after=pinch();
        actions.zoom(after.d/before.d,before,after);
      }
      return;
    }
    const dx=p.x-start.x,dy=p.y-start.y;
    if(mode==='pending') {
      if(Math.hypot(dx,dy)<6)return;
      mode=start.hit?.axis?'edit':'rotate';
      if(mode==='edit') actions.begin(start.hit);
    }
    if(mode==='edit') {
      const axis=start.hit.axis;
      let delta=alongAxis(axis,dx,dy);
      if (start.hit.precise) {
        const elapsed=Math.max(1,p.time-old.time);
        const step=delta-(start.raw??0);
        start.raw=delta;
        // Keep the dead zone as slack rather than jumping six pixels on pickup.
        const travel=Math.hypot(axis.x,axis.y);
        const speed=Math.abs(step)*travel/elapsed;
        const first=start.value===undefined;
        const fine=first ? Math.sign(step)*Math.max(0,Math.abs(step)-5/travel) : step;
        start.value=(start.value??0)+precisionDrag(axis,fine,start.hit.id,first?0:speed);
        delta=start.value;
      }
      actions.edit(delta,p);
    }
    else actions.rotate(p.x-old.x,p.y-old.y);
  }
  function up(id,cancel=false) {
    if(!fingers.delete(id)) return;
    if(mode==='edit') {
      if(cancel)actions.cancel();
      else actions.end();
    }
    if(mode==='pending' && !cancel && start.hit)actions.tap(start.hit);
    if(!fingers.size)mode=start=null;
  }
  return {down,move,up,clear(){ for(const id of fingers.keys())up(id,true); }};
}
