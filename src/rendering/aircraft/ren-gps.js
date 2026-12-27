import { trialById } from '../../domain/time-trial.js';
import { projectShore } from '../../domain/shoreline.js';
import { drawNorth } from './north-indicator.js';
import { raceSeconds } from '../../domain/ring-race.js';
import { recess } from './lcd.js';
import { correctionArrow, navigation, reserveCapacityJ } from '../../domain/ren-practice.js';
import { courseById } from '../../domain/courses.js';

export function gpsRoute(s, runway) {
  const target = runway ? null : navigation(s);
  const route = runway ? '北端まで ' + Math.round(Math.hypot(runway.length - s.forward, s.right)) + ' m' :
    target?.rounding ? target.label :
    target ? (target.label ?? '輪 ' + target.number) + '　' + Math.round(target.metres) + ' m' : s.courseTime != null ? '完走 ' + s.courseTime.toFixed(1) + ' 秒' : s.courseMiss ? '通過失敗' : trialById(s.courseId) && s.courseLeg===3 ? '着水へ' : '自由飛行';
  const time = trialById(s.courseId) ? '' : target && s.t != null ? raceSeconds(Math.max(0,s.t),s.missed,s.centers).toFixed(1) : '';
  return { target, label: route, cue: correctionArrow(target), time, reserve: Math.round(100 * (s.reserve ?? reserveCapacityJ) / reserveCapacityJ) };
}

// Same shoreline, origin and heading as the flight solver. Bake once per
// course so the moving aircraft costs one blit and a few markers per frame.
export function createLakeChart(rings, yaw) {
  const land = projectShore(rings, yaw);
  const tile = document.createElement('canvas');
  tile.width = 360;
  tile.height = 384;
  const ctx = tile.getContext('2d');
  let previous, xy;
  return (dest, course) => {
    if (previous !== course) {
      previous = course;
      const top = course.trial ? course.buoy+220 : course.length;
      const scale = 336 / (top + (course.trial ? 100 : 360));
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
      const metres = course.length > 1000 ? 500 : 100;
      const length = metres*scale;
      ctx.fillStyle = '#10242bc9';
      ctx.fillRect(7,324,Math.max(length+20,96),54);
      ctx.fillStyle = '#f8f7e7';
      ctx.fillRect(16,365,length,4);
      for (const x of [16,16+length/2,16+length-3]) ctx.fillRect(x,358,3,10);
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText(metres+' m', 15, 351);
      ctx.fillStyle = '#173f38';
      ctx.font = 'bold 25px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('松原', 342, 368);
      ctx.textAlign = 'left';
    }
    dest.drawImage(tile, 0, 116);
    return xy;
  };
}

export function drawRenGps(ctx, s, instruments, northInCourse, runway, { label: route, reserve, target, cue, time }, chart, night = false, header) {
  const ink = '#10242b', white = '#f0f6e4', aqua = '#b1f3da', gold = '#ffda79';
  const course = courseById(s.courseId), gates = course.gates;
  function text(value,x,y,size,color=white,align='center',width=330) {
    ctx.font = '700 ' + size + 'px "Helvetica Neue",sans-serif';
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
    text(instruments.airspeed.toFixed(1),90,104,86,primary,'center',158);
    text(instruments.altitude.toFixed(1),270,104,86,primary,'center',158);
    ctx.fillStyle='#67786e';ctx.fillRect(178,8,4,101);
  }
  ctx.save();
  const chartHeight=header ? 384 : 292;
  if (header) ctx.translate(0,100);
  ctx.beginPath();ctx.rect(0,116,360,chartHeight);ctx.clip();
  ctx.fillStyle = '#135578';
  ctx.fillRect(0,116,360,chartHeight);
  const xy = chart && !runway ? chart(ctx, course) :
    ({right,forward}) => [180 + (right-s.right)*1.35, 359-(forward-s.forward)*1.35];
  const [ox,oy]=xy({right:0,forward:0});
  if (night) { ctx.fillStyle='#04153257';ctx.fillRect(0,116,360,chartHeight); }
  if (runway) {
    ctx.fillStyle='#687877';ctx.fillRect(ox-.675*runway.width,oy-1.35*runway.length,runway.width*1.35,runway.length*1.35);
  } else if (course.trial) {
    const [x,y]=xy(gates[1]);
    const [left,line]=xy({...gates[0],right:-course.halfWidth});
    const [right]=xy({...gates[0],right:course.halfWidth});
    // Show both legs and the suggested turn radius. Either direction counts.
    const radius=xy({...gates[1],right:course.approachOffset})[0]-x;
    ctx.strokeStyle='#e5f9ee';ctx.lineWidth=3;ctx.setLineDash([7,6]);
    const lane=xy({...gates[0],right:45})[0]-x;
    ctx.beginPath();ctx.moveTo(x-lane,line);ctx.lineTo(x-radius,y);
    ctx.arc(x,y,radius,Math.PI,2*Math.PI);ctx.lineTo(x+lane,line);ctx.stroke();ctx.setLineDash([]);
    // Mark two open landing lanes to either side of the platform.
    for (const sign of [-1,1]) {
      const [tx,ty]=xy({right:sign*45,forward:course.line-38});
      ctx.strokeStyle='#98ffce';ctx.lineWidth=3;
      ctx.beginPath();ctx.moveTo(tx,line);ctx.lineTo(tx,ty);ctx.stroke();
      ctx.beginPath();ctx.arc(tx,ty,4,0,Math.PI*2);ctx.fillStyle='#98ffce';ctx.fill();
    }
    ctx.strokeStyle=aqua;ctx.lineWidth=5;
    ctx.beginPath();ctx.moveTo(left,line);ctx.lineTo(right,line);ctx.stroke();
    ctx.fillStyle=gold;ctx.beginPath();ctx.arc(x,y,8,0,2*Math.PI);ctx.fill();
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
    ctx.translate(gx,gy);
    ctx.rotate(s.ghost.heading);
    ctx.fillStyle='#55fbea';
    ctx.strokeStyle=ink;
    ctx.lineWidth=3;
    ctx.beginPath();ctx.moveTo(0,-17);ctx.lineTo(12,12);ctx.lineTo(-12,12);ctx.closePath();
    ctx.fill();ctx.stroke();
    ctx.restore();
  }
  const [px,py]=xy(s);
  ctx.translate(Math.max(16,Math.min(344,px)),Math.max(132,Math.min(100+chartHeight,py)));
  ctx.scale(.7,.7);ctx.rotate(s.track ?? 0);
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
