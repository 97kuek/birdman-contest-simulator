import { pilotMoments } from './trainer-pilot.js';

// Fictional weight-shift glider. Dimensions are metres except where specified.
// The zero setting uses the simulator's existing 25.1 m training profile.
export const trainerSettings = {
  span:     { label:'翼幅', unit:'m', min:22, max:28, step:.1, initial:25.1, part:'wing' },
  incidence:{ label:'取付角', unit:'°', min:2.2, max:4.2, step:.1, initial:3.2, part:'wing' },
  wall:     { label:'桁の肉厚', unit:'mm', min:.7, max:1.4, step:.05, initial:1, part:'wing' },
  joint:    { label:'上反の開始位置', unit:'%', min:30, max:85, step:1, initial:60, part:'wing' },
  angle:    { label:'上反角', unit:'°', min:0, max:14, step:.5, initial:8, part:'wing' },
  pilot:    { label:'パイロット体重', unit:'kg', min:40, max:85, step:1, initial:48, part:'body' },
  seat:     { label:'搭乗位置', unit:'mm', min:-60, max:60, step:1, initial:0, part:'body' },
  mount:    { label:'主翼取付位置', unit:'mm', min:-80, max:80, step:1, initial:0, part:'body' },
  boom:     { label:'ブーム長', unit:'m', min:2.3, max:3, step:.05, initial:2.65, part:'tail' },
  // Trim target only. It must never rescale the reference lift curve.
  designSpeed:{ label:'設計速度', unit:'m/s', min:7, max:16, step:.1, initial:10.5, part:'tail' },
  tailIncidence:{ label:'水平尾翼の取付角', unit:'°', min:-5, max:5, step:.01, initial:0, part:'tail' },
  tail:     { label:'水平尾翼幅', unit:'m', min:2.8, max:3.7, step:.05, initial:3.2, part:'tail' },
};

export const trainerColors = {
  wing:'#e9e6d3', tip:'#d84620', body:'#c43417', boom:'#25353d', tail:'#e6e3cb', fin:'#c43417',
};

export function sparZ(f) { return .36*f**3; }
export function trainerChord(f) { return .93-.648*f*f; }

// Local section coordinates from the spar. Negative sine is the underside.
export function wingSection(d,f,u,sine) {
  const tip=Math.max(0,(f-.985)/.015);
  const chord=trainerChord(f)*(1-.98*tip*tip*(3-2*tip));
  const angle=(d.incidence-1.8*f*f)*Math.PI/180;
  const h=chord*((.063-.014*u)*sine*(1.3-.6*u)+.033*(4*u*(1-u))-.029);
  const aft=(u-.35)*chord;
  return {dy:h*Math.cos(angle)-aft*Math.sin(angle), dz:aft*Math.cos(angle)+h*Math.sin(angle)};
}

export function wingRise(d,x) {
  return Math.max(0,Math.abs(x)-d.span*.005*d.joint)*Math.tan(d.angle*Math.PI/180);
}

function developedRatio(joint,angle) {
  return joint/100+(1-joint/100)/Math.cos(angle*Math.PI/180);
}

export function trainerDesign(values = {}) {
  const design = { aircraftId:'custom' };
  for (const [key, { min,max,step,initial }] of Object.entries(trainerSettings)) {
    const raw = Number.isFinite(values?.[key]) ? values[key] : initial;
    const steps = Math.round((Math.max(min,Math.min(max,raw))-min)/step);
    design[key] = +(min+step*steps).toFixed(2);
  }
  design.colors = {};
  for (const [part, fallback] of Object.entries(trainerColors)) {
    const value = values?.colors?.[part];
    design.colors[part] = typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  }
  return design;
}

// Constant outer diameter, laminate and taper. Use the ratios of tube
// section area (mass), I (EI and section modulus) and J (GJ). The thin
// equivalent tube is a scaling law; absolute stiffness comes from wing flex.
export function trainerProfile(base, values) {
  const d = trainerDesign(values);
  const span = d.span/base.design.span, chord = base.chord;
  // Span is the projected width. The outboard spar follows the inclined panel.
  const developed = span*developedRatio(d.joint,d.angle) /
    developedRatio(trainerSettings.joint.initial,trainerSettings.angle.initial);
  const section = (wall,n) => 40**n - (40-wall)**n;
  const material = section(d.wall,2)/section(1,2);
  const stiffness = section(d.wall,4)/section(1,4);
  // Each ratio uses its own QX-20 chart denominator (see docs/trainer.md).
  const scale = base.emptyMass/45;
  const originalWing = 26.76*scale;
  const spar = originalWing*(15.90/26.40);
  const sparMass = spar*developed*material;
  const wingMass = (originalWing-spar)*developed + sparMass;
  const tailScale = d.tail/trainerSettings.tail.initial;
  const length = d.boom-trainerSettings.boom.initial;
  // The boom starts 1.02 m behind the datum. Weigh the entire tube
  // and the moved tail rather than putting all extra mass at the tip.
  const originalBoom = 1.5, originalTail = 2.87*scale;
  const horizontal = originalTail*base.tailArea/(base.tailArea+base.finArea);
  const vertical = originalTail-horizontal;
  const boomMass = originalBoom*d.boom/trainerSettings.boom.initial;
  const tailMass = horizontal*tailScale + vertical;
  const station = 1.02+d.boom/2, end = base.tailArm+length;
  const massDelta = (wingMass-originalWing)+(boomMass-originalBoom)+(tailMass-originalTail);
  // Baseline includes the seated pilot. Only add the change in first/second moments.
  const originalPilot = trainerSettings.pilot.initial, pilotDelta = d.pilot-originalPilot;
  // Stations are measured aft of the original loaded CG, fixed to the pod.
  const seatOffset = d.seat/1000, mountOffset = d.mount/1000;
  const originalSeat = -.10, pilotStation = originalSeat + seatOffset;
  const mass = base.mass+massDelta+pilotDelta;
  const releaseCgShift = pilotMoments(0,0).dx * d.pilot/mass;
  const originalStation = 1.02+trainerSettings.boom.initial/2;
  const tailMoment = n => horizontal*(tailScale*end**n - base.tailArm**n)
    + vertical*((base.finArm+length)**n - base.finArm**n);
  const movingMoment = n => wingMass*mountOffset**n
    + d.pilot*pilotStation**n - originalPilot*originalSeat**n;
  const cg = (boomMass*station - originalBoom*originalStation + tailMoment(1) + movingMoment(1))/mass;
  // The wing, its aerodynamic centre and MAC translate together.
  const wingAft = mountOffset-cg;
  const inertiaDelta = boomMass*(station**2+d.boom**2/12)
    - originalBoom*(originalStation**2+trainerSettings.boom.initial**2/12)
    + tailMoment(2) + movingMoment(2) + pilotDelta*.4**2 - mass*cg**2;
  // Integrate x² for a linearly tapered wing (tip density 20% of root).
  const rollDelta = (wingMass*span**2-originalWing)*(base.design.span/2)**2*2/9 +
    horizontal*(tailScale*d.tail**2-trainerSettings.tail.initial**2)/12;
  return {
    ...base, reference:base, trainer:d, mass, releaseCgShift, emptyMass:base.emptyMass+massDelta,
    pilotStation, developed, originalWing, wingMass, sparMass, boomMass, tailMass, stiffness, cg, seatOffset, wingAft, tailScale, boomDelta:length,
    tailArea:base.tailArea*tailScale, tailArm:end-cg, finArm:base.finArm+length-cg,
    wingMomentArmChords:base.wingMomentArmChords-wingAft/chord,
    pitchInertia:base.pitchInertia+inertiaDelta, rollInertia:base.rollInertia+rollDelta,
    yawInertia:base.yawInertia+inertiaDelta+rollDelta,
  };
}
