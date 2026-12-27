import { Group, LOD, MathUtils, Mesh, MeshLambertMaterial } from 'three';
import { handlingStation, sparAt } from '../../domain/ren-wing.js';
import { paintedParts } from '../painted-parts.js';

// Approximate the short hanging loops visible in the team's 2016 test
// flight photographs. They are handling lines, not structural stays.
function looseLine() {
  const parts = paintedParts();
  const ochre = 0xf2ad42;
  parts.line(ochre, .009, [[0,0,0],[0,-.24,.01],[.008,-.64,.069],[0,-.87,.125]], 5, false, 5);
  parts.line(ochre, .008, [[0,-.87,.125],[.044,-.976,.155],[0,-1.065,.182],
    [-.044,-.976,.155],[0,-.87,.125]], 12, false, 5);
  parts.oval(0xac6028, 0,-.87,.125, .015,.026,.015, 5);
  return parts.finish();
}

export function fitCords(model) {
  const station = handlingStation * model.getObjectByName('main-wing').scale.x;
  const geometry = looseLine();
  const material = new MeshLambertMaterial({ vertexColors: true });
  const cords = [-1, 1].map(side => {
    const lod = new LOD();
    lod.name = side < 0 ? 'left-wing-cord' : 'right-wing-cord';
    lod.userData.excludeFromHull = true;
    lod.visible = false;
    lod.addLevel(new Mesh(geometry, material), 0);
    lod.addLevel(new Group(), 55, .1);
    model.add(lod);
    return { side, lod, tip: side < 0 ? 'leftTip' : 'rightTip' };
  });
  model.userData.bindCordRunners = members => {
    for (const cord of cords) cord.runner = members.find(actor => actor.side === cord.side);
  };
  return sample => {
    const ramp = sample.rampTravel !== undefined;
    const flying = sample.t !== undefined && sample.forward !== undefined;
    for (const { lod, side, runner, tip } of cords) {
      lod.visible = ramp ? runner?.line.mesh.visible === false : flying;
      if (!lod.visible) continue;
      lod.position.set(side * station, sparAt(handlingStation, sample.wing?.[tip] ?? 0), 0);
      // Each runner can release at a different point. Ease the slack out
      // of the inboard reach, then trail with relative airflow. No state
      // is integrated here, so rewinding the replay gives the same pose.
      const held = ramp ? 1 - MathUtils.smoothstep(sample.rampTravel - runner.handoff.travel, 0, 1.8) : 0;
      const time = sample.windTime ?? sample.t ?? 0;
      const speed = sample.speed ?? 0;
      const flutter = Math.min(1, speed / 7) * Math.sin(12 * time + side);
      const drift = (sample.crosswind ?? 0) + (sample.groundSpeed ?? 0) * Math.sin((sample.track ?? 0) - (sample.heading ?? 0));
      lod.rotation.set(-(sample.pitch ?? 0) - Math.atan2(speed, 14) + .032 * flutter,
        .26 * side + .18 * flutter,
        (sample.bank ?? 0) - Math.atan2(drift, 12) - side * held + .045 * flutter, 'ZXY');
      lod.scale.y = 1 + 1.65 * held;
    }
  };
}
