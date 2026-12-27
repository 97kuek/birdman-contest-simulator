import { trialById, courseMargin } from '../../domain/time-trial.js';
import { arcPoint, turnForecast } from '../../domain/trial-turn.js';
import { projectShore } from '../../domain/shoreline.js';
import { drawNorth } from './north-indicator.js';
import { raceSeconds } from '../../domain/ring-race.js';
import { recess } from './lcd.js';
import { correctionArrow, navigation, reserveCapacityJ } from '../../domain/ren-practice.js';
import { courseById } from '../../domain/courses.js';
import { flightFont, readingWidth } from '../flight-type.js';

export function gpsRoute(s, runway, aircraftId) {
  const target = runway ? null : navigation(s);
  const route = runway ? '北端まで ' + Math.round(Math.hypot(runway.length - s.forward, s.right)) + ' m' :
    target?.rounding ? target.label :
    target ? (target.label ?? '輪 ' + target.number) + '　' + Math.round(target.metres) + ' m' : s.courseTime != null ? '完走 ' + s.courseTime.toFixed(1) + ' 秒' : s.courseMiss ? '通過失敗' : trialById(s.courseId) && s.courseLeg===3 ? '着水へ' : '自由飛行';
  const time = trialById(s.courseId) ? '' : target && s.t != null ? raceSeconds(Math.max(0,s.t),s.missed,s.centers).toFixed(1) : '';
  return { aircraftId, target, label: route, cue: correctionArrow(target), time, reserve: Math.round(100 * (s.reserve ?? reserveCapacityJ) / reserveCapacityJ) };
}

// Zoom a cached chart continuously about the current turn. Keep the hull
// and buoy in frame even on a wide approach. Replays use the identical crop.
export function chartWindow(course, sample, scale) {
  if (!course.trial || !sample) return {zoom:1,x:0,y:0};
  const d=sample.forward-course.buoy;
  const u=Math.max(0,Math.min(1,(230-Math.abs(d))/155));
  const zoom=1 + u*u*(3-2*u)*(Math.min(2.7,1.10/scale)-1);
  const px=180 + sample.right*scale*.56;
  const py=24 + (220-d*.55)*scale;
  const x=Math.min(0,Math.max(360*(1-zoom),180-px*zoom));
  const y=Math.min(0,Math.max(384*(1-zoom),192-py*zoom));
  return {zoom,x,y};
}

// Same shoreline, origin and heading as the flight solver. Bake once per
// course so the moving aircraft costs one blit and a few markers per frame.
export function createLakeChart(rings, yaw) {
  const land = projectShore(rings, yaw);
  const tile = document.createElement('canvas');
  tile.width = 360;
  tile.height = 384;
  const ctx = tile.getContext('2d');
  let previous, xy, scale;
  return (dest, course, sample) => {
    if (previous !== course) {
      previous = course;
      const top = course.trial ? course.buoy+220 : course.length;
      scale = 336 / (top + (course.trial ? 100 : 360));
      xy = ({ right, forward }) => [180 + right * scale, 140 + (top - forward) * scale];
      ctx.fillStyle = '#087ca5';
      ctx.fillRect(0, 0, 360, tile.height);
      // Project the graticule at fixed intervals in course coordinates.
      ctx.fillStyle = '#d4f1eb33';
      const step = (course.length > 1000 ? 250 : 100)*scale;
      for (let x=180%step;x<360;x+=step) ctx.fillRect(x,0,1.6,tile.height);
      for (let y=(24+top*scale)%step;y<tile.height;y+=step) ctx.fillRect(0,y,360,1.6);
      ctx.save();
      ctx.translate(180, 24 + top * scale);
      ctx.scale(scale, -scale);
      ctx.beginPath();
      for (const ring of land) {
        ctx.moveTo(...ring[0]);
        for (let i = 1; i < ring.length; i++) ctx.lineTo(...ring[i]);
        ctx.closePath();
      }
      ctx.lineJoin = 'round';
      ctx.lineWidth = 30 / scale;
      ctx.strokeStyle = '#0498b8';
      ctx.stroke();
      ctx.lineWidth = 8 / scale;
      ctx.strokeStyle = '#92efdc';
      ctx.stroke();
      ctx.fillStyle = '#99d69a';
      ctx.fill('evenodd');
      ctx.restore();
      if(course.trial) {
        const [w,y]=xy({right:-courseMargin,forward:course.buoy+courseMargin});
        ctx.fillStyle='#b746385e';
        ctx.fillRect(0,0,w,384);
        ctx.fillRect(360-w,0,w,384);
        ctx.fillRect(w,0,360-2*w,y-116);
      }
    }
    const {zoom,x,y}=chartWindow(course,sample,scale);
    dest.drawImage(tile,x,116+y,360*zoom,384*zoom);
    const metres=course.length>1000?500:100;
    const length=metres*scale*zoom;
    dest.fillStyle='#10242bc9';
    dest.fillRect(7,440,Math.max(length+20,96),54);
    dest.fillStyle='#f8f7e7';
    dest.fillRect(16,481,length,4);
    for(const bar of [16,16+length/2,16+length-3])dest.fillRect(bar,474,3,10);
    dest.font=flightFont(24,750);
    dest.textAlign='left';
    dest.fillText(metres+' m',15,467);
    if(zoom===1)return xy;
    return point=>{
      const [a,b]=xy(point);
      return [x+a*zoom,116+y+(b-116)*zoom];
    };
  };
}

// The coloured lane is the section still to fly. Progress round the pole
// comes from position, not yaw: a tight turn on the wrong side never fills it.
export function turnSweep(s, course, side) {
  return Math.atan2(Math.max(0,s.forward-course.buoy),side*s.right);
}

function drawTrialRoute(ctx, xy, course, s, target) {
  const [x,y]=xy(course.gates[1]);
  const [left,line]=xy({right:-course.halfWidth,forward:course.line});
  const right=2*x-left;
  const scale=(x-left)/course.halfWidth;
  const radius=scale*course.approachOffset, lane=scale*45;
  const side=target?.side ?? s.turnSide;
  const mint='#72ffce';
  ctx.save();
  ctx.lineCap='round';
  // Mirror one course about the buoy so the pilot's side is always left
  // in this local frame. The underlying shoreline stays fixed.
  ctx.translate(x,y);
  ctx.scale(side>0?-1:1,1);
  const bottom=line-y;
  ctx.beginPath();
  ctx.moveTo(-lane,bottom);
  ctx.lineTo(-radius,0);
  ctx.arc(0,0,radius,Math.PI,2*Math.PI);
  ctx.lineTo(lane,bottom);
  ctx.strokeStyle='#dcf9ff99';ctx.lineWidth=3;ctx.setLineDash([6,8]);ctx.stroke();ctx.setLineDash([]);
  if(target && s.courseLeg>0) {
    const inbound=s.courseLeg===2;
    const arc=target.rounding ? turnSweep(s,course,side) : 0;
    ctx.beginPath();
    if(!inbound) {
      if(!target.rounding) { ctx.moveTo(-lane,bottom); ctx.lineTo(-radius,0); }
      ctx.arc(0,0,radius,Math.PI+arc,2*Math.PI);
    } else ctx.moveTo(radius,0);
    ctx.lineTo(lane,bottom);
    ctx.lineWidth=7;ctx.strokeStyle='#053f5f';ctx.stroke();
    ctx.lineWidth=4;ctx.strokeStyle=mint;ctx.stroke();
    function arrow(px,py,angle) {
      ctx.save();ctx.translate(px,py);ctx.rotate(angle);
      ctx.fillStyle=mint;
      ctx.beginPath();ctx.moveTo(12,0);ctx.lineTo(-9,10);ctx.lineTo(-6,0);ctx.lineTo(-9,-10);
      ctx.closePath();ctx.fill();ctx.restore();
    }
    if(!inbound && arc<Math.PI/2) arrow(0,-radius,0);
    arrow(radius+(lane-radius)*.22,bottom*.22,Math.atan2(bottom,lane-radius));
    if(target.rounding) {
      // Exit is anywhere on the opposite side, not just at the target radius.
      ctx.strokeStyle=mint;ctx.lineWidth=3;ctx.setLineDash([5,8]);
      ctx.beginPath();ctx.moveTo(19,0);ctx.lineTo(courseMargin*scale,0);ctx.stroke();ctx.setLineDash([]);
    }
  }
  ctx.restore();
  for (const sign of [-1,1]) {
    const tx=x+sign*lane,ty=line+38*scale;
    ctx.strokeStyle=mint;ctx.lineWidth=4;
    ctx.beginPath();ctx.moveTo(tx,line);ctx.lineTo(tx,ty);ctx.stroke();
    ctx.beginPath();ctx.arc(tx,ty,5,0,Math.PI*2);ctx.fillStyle=mint;ctx.fill();
  }
  ctx.strokeStyle=s.courseLeg===1?'#b1f3da':mint;ctx.lineWidth=6;
  ctx.beginPath();ctx.moveTo(left,line);ctx.lineTo(right,line);ctx.stroke();
  function mark(px,py,r,fill) {
    ctx.fillStyle=fill;ctx.strokeStyle='#fffefa';ctx.lineWidth=4;
    ctx.beginPath();ctx.arc(px,py,r,0,Math.PI*2);ctx.fill();ctx.stroke();
  }
  for(const post of [left,right]) mark(post,line,8,'#0563b3');
  mark(x,y,11,'#ff6000');
}

export function drawRenGps(ctx, s, instruments, northInCourse, runway, { aircraftId, label: route, reserve, target, cue, time }, chart, night = false, header) {
  const ink = '#10242b', white = '#f0f6e4', aqua = '#b1f3da', gold = '#ffda79';
  const course = courseById(s.courseId), gates = course.gates;
  function text(value,x,y,size,color=white,align='center',width=330) {
    ctx.font = flightFont(size,750);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(value,x,y,width);
  }
  ctx.fillStyle=ink;
  ctx.fillRect(0,0,360,600);
  if (header) {
    ctx.save();
    ctx.scale(.6,.72);
    ctx.textAlign='center';
    header();
    ctx.restore();
  } else {
    const primary = night ? gold : ink;
    ctx.fillStyle=night ? '#0d1b22' : '#e4ecd8';
    ctx.fillRect(0,0,360,116);
    text('対気 m/s',90,34,31,primary);
    text('高度 m',270,34,31,primary);
    const speed=instruments.airspeed.toFixed(1), height=instruments.altitude.toFixed(1);
    text(speed,90,104,86,primary,'center',readingWidth(speed,158));
    text(height,270,104,86,primary,'center',readingWidth(height,158));
    ctx.fillStyle='#67786e';ctx.fillRect(178,8,4,101);
  }
  ctx.save();
  const chartHeight=header ? 384 : 292;
  if (header) ctx.translate(0,100);
  ctx.beginPath();ctx.rect(0,116,360,chartHeight);ctx.clip();
  ctx.fillStyle = '#135578';
  ctx.fillRect(0,116,360,chartHeight);
  const xy = chart && !runway ? chart(ctx, course, s) :
    ({right,forward}) => [180 + (right-s.right)*1.35, 359-(forward-s.forward)*1.35];
  const [ox,oy]=xy({right:0,forward:0});
  if (night) { ctx.fillStyle='#04153257';ctx.fillRect(0,116,360,chartHeight); }
  if (runway) {
    ctx.fillStyle='#687877';ctx.fillRect(ox-.675*runway.width,oy-1.35*runway.length,runway.width*1.35,runway.length*1.35);
  } else if (course.trial) {
    drawTrialRoute(ctx,xy,course,s,target);
  } else if (s.courseLeg != null) {
    ctx.beginPath();ctx.moveTo(ox,oy);
    for(const g of gates)ctx.lineTo(...xy(g));
    ctx.strokeStyle='#e5f9ee';ctx.lineWidth=5;ctx.setLineDash([8,7]);ctx.stroke();ctx.setLineDash([]);
    for(let i=gates.length-1;i>=s.courseLeg;i--){
      const [x,y]=xy(gates[i]);
      if(y<89)continue;
      ctx.beginPath();ctx.arc(x,y,i===s.courseLeg?12:5,0,2*Math.PI);
      ctx.fillStyle=i===s.courseLeg?gold:'#e1eee3';ctx.fill();
      if (i===s.courseLeg) { ctx.strokeStyle=ink;ctx.lineWidth=3;ctx.stroke(); }

    }
  }
  if (!header && Number.isFinite(s.crosswind)) {
    // Body-relative wind from the same local flow as the propeller.
    const speed = Math.hypot(s.headwind,s.crosswind);
    ctx.save();
    ctx.translate(309,154);
    ctx.rotate(Math.atan2(s.crosswind,s.headwind));
    ctx.fillStyle = gold;
    ctx.beginPath();ctx.moveTo(0,21);ctx.lineTo(-13,-12);ctx.lineTo(0,-5);ctx.lineTo(13,-12);ctx.closePath();ctx.fill();
    ctx.restore();
    text(speed.toFixed(1)+' m/s',307,204,23,gold,'center',103);
  }
  drawNorth(ctx,40,158,northInCourse,23,white);
  if (s.ghost) {
    const [gx,gy]=xy(s.ghost);
    ctx.save();
    ctx.translate(Math.max(13,Math.min(347,gx)),Math.max(132,Math.min(100+chartHeight,gy)));
    ctx.rotate(s.ghost.heading);
    ctx.fillStyle='#55fbea';
    ctx.strokeStyle=ink;
    ctx.lineWidth=3;
    ctx.beginPath();ctx.moveTo(0,-17);ctx.lineTo(12,12);ctx.lineTo(-12,12);ctx.closePath();
    ctx.fill();ctx.stroke();
    ctx.restore();
  }
  const [px,py]=xy(s);
  // A solid track ahead of the pilot, distinct from the dotted course.
  // Show the same constant-bank prediction used by the boatman.
  const forecast=course.trial && s.courseLeg>0 && s.courseLeg<3 && !s.courseMiss && turnForecast(aircraftId,s);
  if (forecast) {
    ctx.lineCap='round';
    ctx.beginPath();ctx.moveTo(px,py);
    let warning=false;
    for (let t=1;t<=9;t++) {
      const point=arcPoint(forecast,s,t);
      warning ||= Math.abs(point.right)>courseMargin || point.forward>course.buoy+courseMargin;
      ctx.lineTo(...xy(point));
    }
    ctx.lineWidth=11;ctx.strokeStyle='#064564cc';ctx.stroke();
    ctx.lineWidth=6;ctx.strokeStyle=warning?'#ff9566':white;ctx.stroke();
  }
  ctx.translate(Math.max(16,Math.min(344,px)),Math.max(132,Math.min(100+chartHeight,py)));
  ctx.scale(.88,.88);ctx.rotate(s.track ?? 0);
  if(!forecast && course.trial && s.courseLeg!=null && s.courseLeg<3 && !s.courseMiss) {
    ctx.strokeStyle='#ffffffb5';ctx.lineWidth=3;
    ctx.beginPath();ctx.moveTo(0,-30);ctx.lineTo(0,-65);ctx.stroke();
  }
  ctx.beginPath();ctx.moveTo(0,-30);ctx.lineTo(18,17);ctx.lineTo(0,9);ctx.lineTo(-18,17);ctx.closePath();
  ctx.lineWidth=4;ctx.strokeStyle=ink;ctx.stroke();ctx.fillStyle=white;ctx.fill();ctx.restore();
  if (header) return;
  if (target) {
    text(target.label ?? target.number+'/'+gates.length,14,459,43,white,'left',111);
    text(cue+' '+Math.round(target.metres)+' m',346,459,49,gold,'right',211);
  } else text(route,180,459,43,gold);
  ctx.fillStyle='#698489';ctx.fillRect(12,475,336,3);
  text(Math.round(s.watts ?? 0)+' W',14,523,42,white,'left',143);
  if (time) text(time+' s',346,523,42,white,'right',176);
  text('余力 '+reserve+'%',13,575,33,aqua,'left',160);
  for (let i=0;i<16;i++) {
    ctx.fillStyle = i < Math.round(reserve*.16) ? (reserve>20?aqua:gold) : '#395257';
    ctx.fillRect(186+i*10,548,8,28);
  }
  recess(ctx,360,600);
}
