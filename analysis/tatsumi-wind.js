import assert from 'node:assert/strict';
import { median } from './tatsumi-observations.js';
import { trainerReferenceWind } from '../src/domain/weather.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

// Both vanes measure angles relative to the forward axis. Invert the
// forward/right/down rotation used in torqueAt. Positive output is up.
export function verticalAir({axial,beta,pitch,bank},alphaDeg) {
  const down=axial*Math.tan(alphaDeg*rad),right=axial*Math.tan(beta);
  return axial*Math.sin(pitch)-Math.cos(pitch)*(down*Math.cos(bank)+right*Math.sin(bank));
}

export function vaneAlpha({axial,q,vane},offset=0) {
  // Approximate the vane location by the upper sensor/pitot mount.
  const localDown=(axial-.571*q)*Math.tan((vane+offset)*rad);
  return Math.atan2(localDown+.13*q,axial)/rad;
}

// Only the fixes are timestamped. Do not pair a held speed with new coordinates.
export function gpsTrack(rows,origin) {
  const fixes=rows.filter((s,i)=>!i||rows[i-1].utc!==s.utc);
  const offset=median(fixes.slice(1).map(s=>s.time-origin-s.utc));
  return fixes.map((s,i)=>{
    const prev=fixes[i-1];
    const t=s.utc+offset;
    assert.ok(!prev || s.utc>prev.utc);
    const north=prev?(s.latitude-prev.latitude)*110950:0;
    const east=prev?(s.longitude-prev.longitude)*111320*Math.cos(s.latitude*rad):0;
    return {...s,t,delay:s.time-origin-t,horizontal:prev?Math.hypot(north,east)/(s.utc-prev.utc):null};
  });
}

// Sensitivity only. The location and strength use the same flight.
export function rising(position) {
  const radius=Math.min(1,Math.abs(position.forward-50)/25);
  return {...trainerReferenceWind(position),updraft:.7*Math.cos(radius*Math.PI/2)**2};
}
