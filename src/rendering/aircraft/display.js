import * as THREE from 'three';
import { InstrumentDetail } from './instrument-detail.js';
import { drawRenGps, gpsRoute, createLakeChart } from './ren-gps.js';
import { WEATHER, windReading } from '../../domain/weather.js';
import { readFlightInstruments } from '../../domain/flight-instruments.js';
import { levelStallSpeed } from '../../domain/aircraft-dynamics.js';
import { aircraftProfile } from '../../domain/aircraft-profiles.js';
import { stableGlide, cruiseBand, cruiseMargin } from '../../domain/glide-state.js';
import { gliderWarnings } from '../../domain/flight-warnings.js';


const WIDTH = 600, HEIGHT = 300;

function gliderReadings(s, profile, altitude, cruise, prior) {
  const warnings = gliderWarnings(s, altitude, prior);
  return {
    cruise,
    range: cruiseBand(cruise),
    warnings,
    heightAlert: warnings.approach === 'imminent' ? '着水注意' : warnings.low ? '低高度' : '',
    shift: Math.round((s.bodyShift ?? 0) * 1000),
    rudder: Math.round(s.rudderDeg ?? 0),
    elevator: profile.elevatorLimitDeg ? Math.round(s.elevatorDeg ?? 0) : null,
  };
}

function deflection(value, negative, positive, unit) {
  return value === 0 ? '中立' : (value > 0 ? positive : negative) + Math.abs(value) + unit;
}

// A single LCD mounted inside the glider. The telemetry also describes the WebGL
// canvas for readers that cannot see the texture.
export function createCockpitDisplay(aircraft, { describe, aircraftId, designSpeed, currentDesign, northInCourse = 0, weather, shoreRings, runway, courseSelected }) {
  const canvas = document.createElement('canvas');
  const gps = aircraftId === 'ren';
  let design, profile = aircraftProfile(aircraftId);
  let stallSpeed = gps ? 0 : levelStallSpeed(profile);
  const chart = gps && shoreRings ? createLakeChart(shoreRings, northInCourse) : null;
  canvas.width = gps ? 360 : WIDTH;
  canvas.height = gps ? 600 : HEIGHT;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  texture.colorSpace = THREE.SRGBColorSpace;
  // glTF puts the top of the authored display at V = 0.
  texture.flipY = false;
  const face = aircraft.getObjectByName('cockpit-screen');
  const housing = aircraft.getObjectByName('cockpit-instrument-hardware');
  const mount = face.parent;
  if (mount.name === 'cockpit-display-mount') mount.scale.multiplyScalar(gps ? 1.19 : 1.32);
  mount.add(new InstrumentDetail(housing, face), face);
  face.material = gps ? new THREE.MeshStandardMaterial({
    map: texture, color: 0x777b78, roughness: .26, metalness: 0,
    emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: .84, toneMapped: false,
  }) : new THREE.MeshBasicMaterial({map:texture,toneMapped:false,alphaTest:.5});
  ctx.textAlign = 'center';

  // Keep telemetry and accessible descriptions current even in exterior
  // views. Rasterise only the last sample, when the LCD is actually drawn.
  let sample, instruments, previous, pending;
  face.onBeforeRender = () => {
    if (!pending) return;
    pending();
    pending = null;
    texture.needsUpdate = true;
  };
  function update(next) {
    const selected = gps && !runway ? courseSelected?.() : null;
    if (selected && next.courseLeg == null) next = { ...next, courseLeg: 0, courseId: selected };
    // Never carry a warning across a seek, a restart or a change of run.
    const dt = next.t - sample?.t;
    const prior = dt > 0 && dt <= .25 ? instruments?.approach : undefined;
    sample = next;
    instruments = readFlightInstruments(next, aircraftId);
    const onDeck = next.t === undefined;
    const speed = instruments.airspeed.toFixed(1), height = instruments.altitude.toFixed(1);
    const selectedDesign = aircraftId==='custom' ? currentDesign?.() : undefined;
    if (selectedDesign && design!==selectedDesign) {
      design=selectedDesign;
      profile=aircraftProfile(aircraftId,design);
      stallSpeed=levelStallSpeed(profile);
    }
    const panel = !gps && gliderReadings(next, profile, instruments.altitude,
      (aircraftId === 'custom' ? design?.designSpeed ?? designSpeed?.() : null) ?? profile.cruiseSpeed, prior);
    if (panel) {
      panel.stable=!onDeck && next.bottomHeight>0 && !panel.warnings.low &&
        stableGlide(instruments.airspeed,panel.cruise,next.verticalSpeed,next.bank,next.stallExcess);
      Object.assign(instruments,{cruise:panel.cruise,stable:panel.stable},panel.warnings);
    }
    const north = northInCourse - (next.heading ?? 0);
    const bearing = (Math.round(-north * 180/Math.PI) % 360 + 360) % 360;
    const route = gps ? gpsRoute(next, runway) : null;
    // On the platform the first reading precedes the scene's day/night pass.
    const mode = weather?.();
    const night = (WEATHER[mode]?.period ?? document.body?.dataset.period) === 'night';
    // Live and replay samples already contain the wind in aircraft axes.
    // On the ramp and in older recordings, recover it from the launch field.
    const wind = !gps && (Number.isFinite(next.crosswind) && Number.isFinite(next.headwind)
      ? { angle:Math.atan2(-next.crosswind,-next.headwind), speed:Math.hypot(next.headwind,next.crosswind) }
      : mode && windReading(mode,next.heading??0,next,next.windTime??next.t??0));
    const {angle=0,speed:flow=0}=wind || {};
    const direction = flow<.05 ? '無風' :
      ['追い風','左後','左横','左前','向かい風','右前','右横','右後'][(Math.round(angle*4/Math.PI)+8)%8];
    const windSpeed=flow.toFixed(1);
    const draft = Math.abs(next.updraft) >= .055 ? Math.sign(next.updraft) : 0;
    const distance=Math.max(0,Math.floor(next.tailDistance ?? next.distance ?? 0));
    const climb=(next.verticalSpeed??0).toFixed(1).replace(/^-0\.0$/,'0.0');
    const key = gps ? [speed, height, Math.round(next.right), Math.round(next.forward), Math.round(next.track * 90),
      bearing, next.courseId, next.courseLeg, next.crosswind?.toFixed(1), next.headwind?.toFixed(1), Math.round(next.watts), route.label, route.reserve, route.cue, route.time, night].join('/')
      : [bearing, onDeck, speed, height, panel.rudder, panel.shift, panel.elevator, panel.cruise, stallSpeed, panel.warnings.stall,
        panel.heightAlert, panel.stable, night, windSpeed, direction, Math.round(angle*57.3), draft, distance, climb].join('/');
    if (key === previous) return;
    previous = key;
    if (gps) face.material.emissiveIntensity = night ? .49 : .84;

    if (gps) {
      pending = () => drawRenGps(ctx, next, instruments, northInCourse, runway, route, chart, night);
      describe('対気速度 ' + speed + ' m/s、高度 ' + height + ' m、' + route.label +
        '、余力' + route.reserve + '%。 機首方位 ' + bearing + '度。');
      return;
    }
    pending = () => drawPanel(speed,height,night,{onDeck,angle,flow,direction,draft,distance,climb},panel);
    const warnings = (panel.warnings.stall ? '失速注意。' : '') + (panel.heightAlert ? panel.heightAlert+'。' : '');
    const controls = '、体重移動 ' + deflection(panel.shift, '前', '後', ' mm') +
      (panel.elevator == null ? '' : '、昇降舵 ' + deflection(panel.elevator, '下げ', '上げ', '°')) +
      '、ラダー ' + deflection(panel.rudder, '左', '右', '°');
    describe(warnings + '対気速度 ' + speed + ' m/s、巡航目安 ' + panel.range + ' m/s、推定高度 ' + height +
      ' m、機首方位 ' + bearing + '度、' + direction + ' ' + windSpeed + ' m/s' +
      (onDeck ? '' : '、距離 ' + distance + ' m、昇降 ' + climb + ' m/s' +
        (draft ? draft>0?'、上昇気流':'、下降気流' : '') + controls) + '。');
  }

  function drawPanel(speed,height,night,{onDeck,angle:windAngle,flow,direction,draft,distance,climb},panel) {
    const ink=night?'#f0fffe':'#103555', paper=night?'#102e50':'#f7ffff';
    const blue=night?'#7cdaff':'#0064a7',rail=night?'#325577':'#d2e6ef';
    const team={ryukai:'#00679c',qx25:'#993d19',custom:'#9a3354'}[aircraftId]??'#00679c';
    const stable=night?'#61f6b5':'#008353';
    const alert=night?'#ffac76':'#c63527';
    const text=(value,x,y,size,color=ink,width=WIDTH)=>{
      ctx.fillStyle=color;
      ctx.font='800 '+size+'px "Avenir Next", "Helvetica Neue", "Hiragino Sans", sans-serif';
      ctx.fillText(value,x,y,width);
    };
    function band(x,y,w,h,r,paint) {
      ctx.fillStyle=paint;
      ctx.beginPath();
      ctx.roundRect(x,y,w,h,r);
      ctx.fill();
    }
    ctx.clearRect(0,0,WIDTH,HEIGHT);
    band(0,0,WIDTH,HEIGHT,27,paper);
    const ribbon=ctx.createLinearGradient(0,0,WIDTH,0);
    ribbon.addColorStop(0,team);
    ribbon.addColorStop(1,aircraftId==='qx25'?'#c05e00':aircraftId==='custom'?'#ce4431':'#007d96');
    band(0,0,WIDTH,62,[27,27,0,0],ribbon);
    function windArrow(x) {
      ctx.save();ctx.translate(x,31);ctx.rotate(windAngle);
      ctx.strokeStyle='#adffed';ctx.lineWidth=9;ctx.lineCap='round';ctx.lineJoin='round';
      ctx.beginPath();ctx.moveTo(0,17);ctx.lineTo(0,-17);
      ctx.moveTo(-14,-3);ctx.lineTo(0,-17);ctx.lineTo(14,-3);ctx.stroke();ctx.restore();
    }
    if(onDeck){
      if(flow<.05) text('無風',300,47,43,'white');
      else {
        const along=Math.cos(windAngle);
        const wind=along<-.5?'向かい風':along>.5?'追い風':Math.sin(windAngle)>0?'左から':'右から';
        windArrow(81);
        text(wind,225,46,42,'white');
        text(flow<1.5?'弱い':flow<3?'ふつう':'強い',455,46,41,'white');
      }
    } else {
      text(distance+' m',109,49,51,'white',184);
      band(209,10,3,42,1,'#ffffff70');
      if(flow<.05) text('無風',395,46,40,'white');
      else {
        windArrow(251);
        text(direction+' '+flow.toFixed(1)+' m/s',409,45,38,'white',247);
      }
      if(draft){
        // Double chevron for vertical air, separate from the climb needle.
        ctx.strokeStyle=draft>0?'#adffed':'#ffe2a4';ctx.lineWidth=7;ctx.lineJoin='round';
        ctx.beginPath();
        for(const y of [24,39]){
          ctx.moveTo(548,y+6*draft);ctx.lineTo(563,y-6*draft);ctx.lineTo(578,y+6*draft);
        }
        ctx.stroke();
      }
    }
    // The reference arc is anchored at noon. The marker passes through
    // it at design speed, independently of whether the glide is stable.
    const angle=delta=>-Math.PI/2+THREE.MathUtils.clamp(delta/4,-1,1)*1.29;
    const dial=(lo,hi,tint,width)=>{
      ctx.beginPath();
      ctx.arc(155,225,139,angle(lo),angle(hi));
      ctx.strokeStyle=tint;ctx.lineWidth=width;ctx.stroke();
    };
    const stall=panel.warnings.stall;
    const colour=stall?alert:panel.stable?stable:blue;
    ctx.lineCap='round';
    dial(-4,4,rail,15);
    if (!onDeck && stallSpeed>panel.cruise-4)
      dial(-4,Math.min(stallSpeed-panel.cruise,-cruiseMargin),alert,15);
    dial(-cruiseMargin,cruiseMargin,stable,19);
    const a=angle(Number(speed)-panel.cruise);
    const mx=155+139*Math.cos(a),my=225+139*Math.sin(a);
    ctx.beginPath();ctx.arc(mx,my,14,0,Math.PI*2);
    ctx.fillStyle=stall?alert:ink;ctx.fill();ctx.lineWidth=4;ctx.strokeStyle=paper;ctx.stroke();
    text(stall?'失速注意':'速さ m/s',155,155,36,colour,183);
    text(speed,155,254,113,stall?alert:panel.stable?stable:ink,235);
    const low=panel.heightAlert;
    const level=THREE.MathUtils.clamp(+height/12,0,1);
    band(552,88,24,178,12,rail);
    if(level)band(552,266-178*level,24,178*level,12,low?alert:blue);
    text(low||'高さ m',428,145,40,low?alert:blue,200);
    text(height,428,244,110,low?alert:ink,206);
    if(!onDeck){
      const rate=Number(climb),dy=THREE.MathUtils.clamp(-rate*15,-34,34);
      // A horizontal stroke is level. The tip rises or falls with the aircraft.
      const tint=rate<-.85?(low?alert:'#dd731d'):blue;
      ctx.strokeStyle=tint;ctx.lineWidth=9;
      ctx.beginPath();ctx.moveTo(388,268-dy*.35);ctx.lineTo(468,268+dy*.35);ctx.stroke();
      ctx.beginPath();ctx.moveTo(452,256+dy*.18);ctx.lineTo(468,268+dy*.35);ctx.lineTo(449,280+dy*.18);ctx.stroke();
    }
  }
  return { face, update, invalidate() { previous = null; sample = undefined; }, get sample() { return sample; }, get instruments() { return instruments; } };
}
