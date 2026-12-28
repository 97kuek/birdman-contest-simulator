// 2015 format. The gate width, turning clearance and suggested arc are game choices.
const halfWidth = 140, clearance = 2, laneMemoryWidth = 8;
export const landingSeconds=18, courseMargin=230;
function route(id,line,metres) {
  const buoy = line + metres;
  return {
    id, name:metres+' m 往復', length:metres*2, approachOffset:Math.min(82,metres*.28),
    halfWidth, line, buoy, trial:true,
    gates:[line,buoy,line].map(forward=>({forward,right:0})),
  };
}
export const timeTrial = route('tt',150,500);
const short = route('tt200',65,200), middle = route('tt350',100,350);
// Per-aircraft sprint and recovery profiles. Leave v4 times and traces intact.
export const trialVersion = 'trial-v5';
export const trialById = id => id==='tt200' ? short : id==='tt350' ? middle : id==='tt' ? timeTrial : null;
export const trialFor = weather => weather.endsWith('-easy') ? short : weather.endsWith('-normal') ? middle : timeTrial;

export function trialClock(sample) {
  return sample.courseTime ?? sample.splits?.[2]?.score ?? Math.max(0,(sample.t ?? 0) - (sample.splits?.[0]?.elapsed ?? Infinity));
}

// Intersect the actual segment with the gate plane. The race uses solver
// steps, while the GPS uses forecast segments, but both check the same gates.
export function trialCrossing(course,leg,turnSide,a,b) {
  if (Math.abs(b.right)>courseMargin || b.forward>course.buoy+courseMargin ||
      b.forward < -courseMargin || (leg===1 && b.forward<course.line-35))
    return {miss:'コースを外れました',outside:true};
  if (leg>=3) return;
  const mark=course.gates[leg].forward;
  const inbound=!!turnSide || leg===2;
  if (a.forward===b.forward || (inbound ? a.forward<mark || b.forward>mark : a.forward>=mark || b.forward<mark)) return;
  const fraction=(mark-a.forward)/(b.forward-a.forward);
  const right=a.right+fraction*(b.right-a.right);
  if (leg===1) {
    if (Math.abs(right)<clearance) return {miss:'旋回ブイに接触'};
    if (Math.sign(right)===turnSide) return {miss:'ブイの反対側から戻ろう'};
  } else if (Math.abs(right)>course.halfWidth) {
    // Signed correction in the pilot's view at the actual crossing.
    const gateCorrection=(Math.sign(right)*course.halfWidth-right)*(inbound?-1:1);
    return {right,miss:'青い旗の間を通ろう',gateCorrection};
  }
  return {fraction,right};
}

export function timeTrialRace(course=timeTrial) {
  let splits=[], turnSide=0, approachSide=0, turnAt=null, courseTime=null, courseMiss=null, gateCorrection;
  return {
    get finished(){return courseTime!==null || courseMiss!==null;},
    get landing(){return splits.length===3 && !courseMiss;},
    land(){
      if (this.landing) courseTime=splits[2].score;
    },
    step(a,b,t,end){
      if (this.finished) return;
      const leg=splits.length;
      const crossing=trialCrossing(course,leg,turnSide,a,b);
      // Only remember the last clear side as a fallback near the centre.
      // A drift across the course is possible right up to the actual gate.
      if (leg===1 && !turnSide && !crossing?.outside && Math.abs(b.right)>laneMemoryWidth)
        approachSide=Math.sign(b.right);
      if (!leg && crossing?.right!=null) approachSide=crossing.right>0?1:-1;
      // A rejected crossing ends the flight in the current section.
      // Never advance the replay, clock or ghost past an invalid gate.
      if (crossing?.miss) {
        courseMiss=crossing.miss;
        gateCorrection=crossing.gateCorrection;
        return;
      }
      if (leg===3) {
        if(end-splits[2].elapsed>landingSeconds) courseMiss='着水時間を超えました';
        return;
      }
      if (!crossing) return;
      const {fraction,right}=crossing;
      const elapsed=t+fraction*(end-t);
      if (leg===1 && !turnSide) {
        turnSide=Math.sign(right);
        turnAt=elapsed-splits[0].elapsed;
        return;
      }
      const score=elapsed-(splits[0]?.elapsed ?? elapsed);
      splits=[...splits,{elapsed,score}];
    },
    snapshot(){
      return {courseId:course.id,courseLeg:splits.length,courseTime,courseMiss,turnSide,approachSide,turnAt,splits,missed:0,centers:0,
        ...(gateCorrection!=null && {gateCorrection})};
    },
  };
}

const wrap = angle => Math.atan2(Math.sin(angle),Math.cos(angle));

// The clock starts and stops at a plane, not at the centre of a buoy.
// Round to the opposite side before steering home. The suggested offset
// gives the 32 m span clearance and leaves room for a banked turn.
export function trialNavigation({courseId,courseLeg,courseTime,courseMiss,forward,right=0,track=0,turnSide,approachSide}) {
  if (courseLeg==null || courseTime!=null || courseMiss || courseLeg>=3) return null;
  const {line,buoy,approachOffset,length}=trialById(courseId) ?? timeTrial;
  const turn=courseLeg===1, rounding=turn && !!turnSide;
  const along=turn ? buoy-forward : courseLeg ? forward-line : line-forward;
  // Read the approach from the pilot's ground track. If they are about to
  // cross the centre, don't send them back across the pole. After abeam
  // the *measured crossing* always wins, even on the opposite side.
  const projected=turn && !rounding && Math.cos(track)>.5
    ? right+Math.min(35,Math.max(0,along))*Math.tan(track) : right;
  const deadband=turn && along<60 ? clearance : 12;
  const approach=Math.abs(projected)>deadband ? Math.sign(projected) : Math.abs(right)>laneMemoryWidth ? Math.sign(right) : 0;
  const side=turnSide || approach || approachSide || Math.sign(projected) || -1;
  const offset=turn ? side*approachOffset : courseLeg===2 ? -side*45 : 0;
  // Close to the buoy, avoid a hard correction towards its centreline.
  const heading=Math.atan2(offset-right,(courseLeg===2?-1:1)*Math.max(turn?70:95,along));
  const correction=wrap(heading-track);
  const rotation=wrap(-side*track);
  const degrees=Math.max(0,Math.round((rotation < -Math.PI/2 ? rotation+2*Math.PI : rotation)*180/Math.PI));
  // Don't steer home through the same side of the turning mark.
  const crossing=side*right>=-clearance;
  const towardHome=wrap(Math.atan2(-side*45-right,line-forward)-track);
  const exit=rounding && !crossing && degrees>=90 && Math.abs(towardHome)<.22;
  const recover=rounding && !exit && degrees>180 && towardHome*side>0;
  const widen=rounding && crossing && degrees>=115;
  const inbound=courseLeg===2;
  const ahead=Math.cos(track)*(inbound?-1:1);
  // Predict where the ground track (including drift) meets the gate.
  // Aim just inside the threatened flag, not back at a fixed racing line.
  const gateX=!turn && ahead>.05 ? right+Math.max(0,along)*Math.sin(track)/ahead : null;
  const through=gateX!=null && Math.abs(gateX)<=halfWidth-12;
  const aimX=gateX==null ? 0 : Math.sign(gateX)*(halfWidth-36);
  const gateError=wrap(Math.atan2(aimX-right,(inbound?-1:1)*Math.max(1,along))-track);
  const steer=rounding ? exit ? 0 : widen || recover ? side : -side :
    !turn ? through ? 0 : Math.sign(gateError) : Math.abs(correction)>.07?Math.sign(correction):0;
  const outside=!turn && Math.abs(right)>halfWidth;
  return {
    label:turn ? rounding ? (exit?'水平に戻す':widen?'ポールの反対側へ':recover?'岸へ戻す':side<0?'右旋回':'左旋回') : '旋回ポール' : courseLeg?'ゴール':'スタートまで',
    metres:Math.max(0,along), correction:rounding?towardHome:turn?correction:gateError, turn:steer, gateX, through,
    legLength:length/2, towardHome, side, rounding, degrees, exit, outside, widen, recover, projected,
    progress:Math.max(0,Math.min(1,1-along/(courseLeg?length/2:line))),
  };
}
