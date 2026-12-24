import { projectShore } from '../../domain/shoreline.js';
import { drawNorth } from './north-indicator.js';
import { navigation, reserveCapacityJ } from '../../domain/ren-practice.js';
import { courseById } from '../../domain/courses.js';

export function gpsRoute(s, runway) {
  const target = runway ? null : navigation(s);
  const route = runway ? '北端まで ' + Math.round(Math.hypot(runway.length - s.forward, s.right)) + ' m' :
    target ? '輪 ' + target.number + '　' + Math.round(target.metres) + ' m' : s.courseTime != null ? '完走 ' + s.courseTime.toFixed(1) + ' 秒' : s.courseMiss ? '通過失敗' : '自由飛行';
  return { target, label: route, reserve: Math.round(100 * (s.reserve ?? reserveCapacityJ) / reserveCapacityJ) };
}

// Same shoreline, origin and heading as the flight solver. Bake once per
// course so the moving aircraft costs one blit and a few markers per frame.
export function createLakeChart(rings, yaw) {
  const land = projectShore(rings, yaw);
  const tile = document.createElement('canvas');
  tile.width = 360;
  tile.height = 292;
  const ctx = tile.getContext('2d');
  let previous, xy;
  return (dest, course) => {
    if (previous !== course) {
      previous = course;
      const scale = 250 / (course.length + 360);
      xy = ({ right, forward }) => [180 + right * scale, 140 + (course.length - forward) * scale];
      ctx.fillStyle = '#135578';
      ctx.fillRect(0, 0, 360, 292);
      ctx.save();
      ctx.translate(180, 24 + course.length * scale);
      ctx.scale(scale, -scale);
      ctx.beginPath();
      for (const ring of land) {
        ctx.moveTo(...ring[0]);
        for (let i = 1; i < ring.length; i++) ctx.lineTo(...ring[i]);
        ctx.closePath();
      }
      ctx.lineJoin = 'round';
      ctx.lineWidth = 30 / scale;
      ctx.strokeStyle = '#207d94';
      ctx.stroke();
      ctx.lineWidth = 8 / scale;
      ctx.strokeStyle = '#91d4ce';
      ctx.stroke();
      ctx.fillStyle = '#91a97a';
      ctx.fill('evenodd');
      ctx.restore();
      ctx.fillStyle = '#0b3445';
      ctx.fillRect(15, 269, 100 * scale, 5);
      ctx.font = 'bold 21px sans-serif';
      ctx.fillText('100 m', 14, 262);
      ctx.fillStyle = '#173f38';
      ctx.font = 'bold 25px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('松原', 342, 276);
      ctx.textAlign = 'left';
    }
    dest.drawImage(tile, 0, 116);
    return xy;
  };
}

export function drawRenGps(ctx, s, instruments, northInCourse, runway, { label: route, reserve }, chart) {
  const ink = '#03131e', white = '#f5fffb', aqua = '#76f2e0', gold = '#ffdb71';
  const course = courseById(s.courseId), gates = course.gates;
  function text(value,x,y,size,color=white,align='center',width=330) {
    ctx.font = '700 ' + size + 'px "Helvetica Neue",sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(value,x,y,width);
  }
  ctx.fillStyle=ink;
  ctx.fillRect(0,0,360,600);
  text('対気 m/s',90,30,30,aqua);
  text('高度 m',270,30,30,gold);
  text(instruments.airspeed.toFixed(1),90,101,77,white,'center',168);
  text(instruments.altitude.toFixed(1),270,101,77,white,'center',168);
  ctx.fillStyle='#355466';ctx.fillRect(179,10,2,90);
  ctx.save();
  ctx.beginPath();ctx.rect(0,116,360,292);ctx.clip();
  ctx.fillStyle = '#135578';
  ctx.fillRect(0,116,360,292);
  const xy = chart && !runway ? chart(ctx, course) :
    ({right,forward}) => [180 + (right-s.right)*1.35, 359-(forward-s.forward)*1.35];
  const [ox,oy]=xy({right:0,forward:0});
  if (runway) {
    ctx.fillStyle='#687877';ctx.fillRect(ox-.675*runway.width,oy-1.35*runway.length,runway.width*1.35,runway.length*1.35);
  } else if (s.courseLeg != null) {
    ctx.beginPath();ctx.moveTo(ox,oy);
    for(const g of gates)ctx.lineTo(...xy(g));
    ctx.strokeStyle='#c8faff99';ctx.lineWidth=4;ctx.setLineDash([8,7]);ctx.stroke();ctx.setLineDash([]);
    for(let i=gates.length-1;i>=s.courseLeg;i--){
      const [x,y]=xy(gates[i]);
      if(y<89)continue;
      ctx.beginPath();ctx.arc(x,y,i===s.courseLeg?12:5,0,2*Math.PI);
      ctx.fillStyle=i===s.courseLeg?gold:'#aecfda';ctx.fill();

    }
  }
  if (s.ghost) {
    const [x,y] = xy(s.ghost);
    ctx.beginPath();
    ctx.moveTo(x-25,y+7); ctx.lineTo(x,y-5); ctx.lineTo(x+25,y+7);
    ctx.strokeStyle='#75edff';ctx.lineWidth=6;ctx.stroke();
  }
  if (Number.isFinite(s.crosswind)) {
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
  ctx.translate(...xy(s));ctx.scale(.7,.7);ctx.rotate(s.track ?? 0);
  ctx.beginPath();ctx.moveTo(0,-30);ctx.lineTo(18,17);ctx.lineTo(0,9);ctx.lineTo(-18,17);ctx.closePath();
  ctx.lineWidth=4;ctx.strokeStyle=ink;ctx.stroke();ctx.fillStyle=white;ctx.fill();ctx.restore();
  text(route,180,456,42,gold);
  text(Math.round(s.watts ?? 0)+' W',14,526,45,white,'left',158);
  text('余力 '+reserve+'%',346,526,35,aqua,'right',162);
  ctx.fillStyle='#375564';ctx.fillRect(14,552,332,20);
  ctx.fillStyle=reserve>20?aqua:gold;ctx.fillRect(14,552,3.32*reserve,20);
}
