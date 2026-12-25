// Competition rules only. The rider's mechanical work and W′ still use the
// actual power sent to the drivetrain. No velocity or altitude is awarded.
export const sprintLimit = 12;
export const startSprint = 8;
export const missSeconds = 5;
export const centerSeconds = 1;
export const cruiseWatts = 203;

export function raceSeconds(elapsed, missed = 0, centers = 0) {
  return elapsed + missed * missSeconds - centers * centerSeconds;
}

export function ringRace(course) {
  let sprint = startSprint, streak = 0, centers = 0, missed = 0;
  let splits = [], courseTime = null, courseMiss = null;
  return {
    get finished() { return courseTime != null || courseMiss != null; },
    get leg() { return splits.length; },
    power(demand, dt) {
      if (demand <= cruiseWatts) return demand;
      if (sprint < dt - 1e-8) return cruiseWatts;
      sprint = Math.max(0, sprint - dt);
      return demand;
    },
    cross({ miss, centered }, elapsed) {
      if (this.finished) return;
      if (miss) missed++;
      if (centered) centers++;
      streak = centered ? streak + 1 : 0;
      const previous = sprint;
      if (centered) sprint = Math.min(sprintLimit, sprint + Math.min(4, streak + 1));
      const score = raceSeconds(elapsed, missed, centers);
      // Replace the array so old physics samples retain their own splits.
      splits = [...splits, { elapsed, score, miss, centered, streak, earned: sprint - previous }];
      if (course.gates.length - missed < course.required) courseMiss = miss;
      else if (splits.length === course.gates.length) courseTime = score;
    },
    snapshot() {
      return { courseId: course.id, courseLeg: splits.length, courseTime, courseMiss, centers,
        sprint, missed, splits };
    },
  };
}
