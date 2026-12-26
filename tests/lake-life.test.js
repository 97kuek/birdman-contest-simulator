import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { CREWS, crewAt, dolphinsAt, lakeLife } from '../src/rendering/lake-life.js';

const day = { rain: false, period: 'day' };
const meshes = group => {
  const list = [];
  group.traverse(o => { if (o.isMesh) list.push(o); });
  return list;
};
const vertices = group => meshes(group).reduce((n, m) => n + m.geometry.attributes.position.count, 0);

test('湖上の演出は不透明と水面の2描画にまとめ、スマホでは軽くする', () => {
  const desktop = lakeLife(), phone = lakeLife(true);
  assert.ok(desktop instanceof Group);
  assert.equal(typeof desktop.userData.update, 'function');
  assert.equal(meshes(desktop).length, 2);
  assert.equal(meshes(phone).length, 2);
  assert.ok(vertices(phone) < .7 * vertices(desktop));
  const water = meshes(desktop).find(m => m.material.transparent);
  assert.equal(water.material.depthWrite, false);
  assert.equal(water.geometry.attributes.color.itemSize, 4);
});

test('更新は同じバッファを書き換え、夜は隠して雨では続ける', () => {
  const life = lakeLife(true);
  const arrays = meshes(life).map(m => m.geometry.attributes.position.array);
  for (let t = 0; t < 40; t += .37) life.userData.update(t, day);
  assert.ok(meshes(life).every((m, i) => m.geometry.attributes.position.array === arrays[i]));
  assert.ok(arrays.every(a => a.every(Number.isFinite)));
  const alpha = meshes(life).find(m => m.material.transparent).geometry.attributes.color.array;
  assert.ok(alpha.some((a, i) => i % 4 === 3 && a > .1));
  life.userData.update(12, { rain: false, period: 'night' });
  assert.equal(life.visible, false);
  life.userData.update(12, { rain: true, period: 'day' });
  assert.equal(life.visible, true);
});

test('艇はコース中央から40 m以上離れ、操縦席の正面視野にほぼ常に入る', () => {
  const pose = {};
  for (const crews of [CREWS, CREWS.filter(c => c.phone)]) {
    let seen = 0, samples = 0;
    for (let t = 0; t < 900; t += .5, samples++) {
      let ahead = false;
      for (const crew of crews) {
        crewAt(crew, t, pose);
        assert.ok(Math.abs(pose.x) >= 40, `${crew.kind} ${pose.x}`);
        assert.ok(pose.z < -90 && pose.z > -420, `${crew.kind} ${pose.z}`);
        assert.ok(Math.abs(Math.hypot(pose.dx, pose.dz) - 1) < 1e-9);
        if (pose.z < -150 && Math.abs(pose.x / pose.z) < Math.tan(22 * Math.PI / 180)) ahead = true;
      }
      if (ahead) seen++;
    }
    assert.ok(seen > .9 * samples, `${seen}/${samples}`);
  }
});

test('カヤックの刃は左右交互に水をとらえ、カナディアンは戻しで水面から抜く', () => {
  const life = lakeLife();
  const { update, paddles } = life.userData;
  const kayak = paddles.filter(p => p.crew === 2), canoe = paddles.filter(p => p.crew === 1);
  assert.deepEqual(kayak.map(p => p.side), [-1, 1]);
  assert.equal(canoe.length, 1);
  assert.equal(paddles.filter(p => p.crew === 0).length, 4);
  const seen = { left: 0, right: 0, canoeIn: 0, canoeOut: 0 };
  for (let t = 0; t < 3; t += .02) {
    update(t, day);
    const [left, right] = kayak;
    assert.ok(!(left.tip < 0 && right.tip < 0), String(t));
    if (left.tip < -.2) seen.left++;
    if (right.tip < -.2) seen.right++;
    if (canoe[0].tip < -.2) seen.canoeIn++;
    if (canoe[0].tip > .05) seen.canoeOut++;
  }
  assert.ok(Object.values(seen).every(n => n > 5), JSON.stringify(seen));
});

test('イルカの組は時々、水中から2回の弧を描いて跳び、コース中央を避ける', () => {
  const pod = dolphinsAt(0);
  assert.equal(pod.pods.some(d => d.visible), false);
  let pair = 0, peak = -Infinity, arcs = 0, was = false;
  for (let t = 0; t < 400; t += .02) {
    dolphinsAt(t, false, pod);
    const [a, b] = pod.pods;
    if (a.visible && b.visible) pair++;
    for (const d of pod.pods) {
      if (!d.visible) continue;
      peak = Math.max(peak, d.y);
      assert.ok(Math.abs(d.x) > 18 && Math.abs(d.x) < 45 && d.z < -230 && d.z > -520, `${d.x},${d.z}`);
      if (d.y > .8) assert.ok(Math.abs(d.pitch) < 1);
    }
    if (a.visible && !was) {
      arcs++;
      assert.ok(a.y < -.8 && a.pitch > .6, `${a.y},${a.pitch}`);
    }
    if (!a.visible && was) assert.ok(pod.pods[0].pitch < -.6);
    was = a.visible;
  }
  assert.ok(pair > 50);
  assert.ok(peak > 1.4 && peak < 2.5, String(peak));
  assert.ok(arcs >= 10, String(arcs));
});

test('雨の日はイルカの跳躍を減らす', () => {
  const count = rain => {
    const pod = dolphinsAt(0, rain);
    let n = 0, was = false;
    for (let t = 0; t < 1300; t += .05) {
      dolphinsAt(t, rain, pod);
      if (pod.pods[0].visible && !was) n++;
      was = pod.pods[0].visible;
    }
    return n;
  };
  const dry = count(false), wet = count(true);
  assert.ok(dry > 0 && wet < .7 * dry, `${wet}/${dry}`);
});

test('跳躍中のイルカは描画バッファで水面の上に出る', () => {
  const life = lakeLife(true);
  const solid = meshes(life).find(m => !m.material.transparent);
  const y = solid.geometry.attributes.position;
  let t = 0;
  for (; t < 200; t += .05) {
    life.userData.update(t, day);
    if (life.userData.dolphins.pods[0].visible && life.userData.dolphins.pods[0].y > 1) break;
  }
  assert.ok(t < 200);
  const { x: cx, z: cz } = life.userData.dolphins.pods[0];
  let high = -Infinity;
  for (let i = 0; i < y.count; i++) {
    if (Math.hypot(y.getX(i) - cx, y.getZ(i) - cz) < 2) high = Math.max(high, y.getY(i));
  }
  assert.ok(high > 1.2, String(high));
});
