import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamSound } from '../src/presentation/team-sound.js';
import { airframeResponse } from '../src/presentation/flight-sound.js';
import { aircraftDynamics, releaseState } from '../src/domain/aircraft-dynamics.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { launchProfile } from '../src/domain/launch.js';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';

function recorder(load = async name => name) {
  const played = [];
  const node = () => ({ connect: next => next, disconnect() {} });
  const context = {
    currentTime: 0, state: 'running',
    createGain: () => ({ ...node(), gain: { setTargetAtTime() {} } }),
    createBiquadFilter: () => ({ ...node(), frequency: {} }),
    createStereoPanner: () => ({ ...node(), pan: {} }),
    createBufferSource: () => ({
      ...node(),
      start(when, start, length) {
        assert.ok(start >= 0 && start + length <= (this.buffer === 'team' ? 17 : 5.18));
        this.offset = start;
        played.push(this);
      },
      stop() { this.stopped = true; },
    }),
  };
  return { context, played, team: teamSound(context, load) };
}

test('搬入を飛ばすと掛け声を止める。再挑戦では同じ掛け声を反復しない', async () => {
  const {team,played} = recorder();
  team.update('transfer', true);
  await Promise.resolve();
  team.update('align', true);
  await Promise.resolve();
  assert.ok(played[0].stopped);
  assert.equal(played[1].buffer, 'team');
  team.update('countdown', true);
  team.update('flight', true);
  team.departure();
  await Promise.resolve();
  assert.equal(played[2].buffer, 'team');
  team.update('align', true);
  await Promise.resolve();
  assert.ok(played[2].stopped);
  assert.notEqual(played[3].offset, played[1].offset);
  team.update('flight', true);
  team.departure();
  await Promise.resolve();
  assert.equal(played[4].buffer, 'cheer');
});

test('近接した目標で声が重ならず、記録更新後の拍手は実飛行だけで鳴る', async () => {
  const {team,played,context} = recorder();
  team.update('flight', true);
  team.milestone('near');
  team.milestone('300');
  team.milestone('best');
  team.milestone('400');
  await Promise.resolve();
  assert.deepEqual(played.map(s => s.buffer), ['team','cheer']);
  context.currentTime = 4;
  team.milestone('400');
  await Promise.resolve();
  assert.equal(played[2].buffer, 'cheer');
  const score = {outcome:'scored', highlight:'personal'};
  team.update('landing', true);
  team.update('result', true, score);
  await Promise.resolve();
  assert.deepEqual(played.slice(3).map(s => s.buffer), ['cheer','team']);
  team.update('replay', true);
  team.milestone('300');
  team.update('result', true, score);
  await Promise.resolve();
  assert.equal(played.length, 5);
  assert.ok(played.every(s => s.stopped));
});

test('ミュート後や画面遷移後に遅れて届いた音声を再生しない', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const {team,played} = recorder(() => pending);
  team.update('transfer', true);
  team.update('align', true);
  team.update('align', false);
  finish('team');
  await pending;
  team.update('flight', false);
  team.departure();
  team.milestone('near');
  team.update('landing', false);
  team.update('result', false, {outcome:'scored'});
  await Promise.resolve();
  assert.equal(played.length, 0);
});

test('音の変化は機速だけで決めず、失速余裕と荷重・体重移動の速さに追従する', () => {
  const base = {t:2, bodyShift:0, wing:{utilization:.32}, stallExcess:-4*rad};
  const next = {...base,t:2.05};
  const sound = s => airframeResponse(base, {...next,...s});
  assert.deepEqual(sound({}), {buffet:0,flex:0});
  assert.equal(sound({t:.1,stallExcess:rad}).buffet, 0);
  assert.equal(sound({stallExcess:-rad}).buffet, .4);
  assert.equal(sound({stallExcess:rad}).buffet, 1);
  assert.ok(sound({bodyShift:.015}).flex>.9);
  assert.ok(sound({wing:{utilization:.38}}).flex>.9);
  assert.equal(sound({t:3,bodyShift:.1}).flex, 0);
  assert.equal(sound({t:1,bodyShift:-.1}).flex, 0);
  assert.equal(sound({bodyShift:-.1,stallExcess:undefined}).flex, 0);
});

for (const id of ['ryukai','qx25']) {
  test(id + 'の左右翼の迎角のうち先に最大揚力に達する側で音の予兆を判定', () => {
    const profile = aircraftProfile(id), launch = launchProfile();
    const model = aircraftDynamics(profile.design,launch,{aircraftId:id,weather:'calm'});
    const state = {...releaseState(launch,true,false,profile),u:10,w:0,pitch:0};
    const excess = values => model.loadsAt({...state,...values},1).stallExcess;
    const trim = excess({});
    assert.ok(trim < 0);
    assert.ok(excess({pitch:-trim + rad}) > 0);
    assert.ok(excess({p:.12}) > trim);
    assert.ok(Math.abs(excess({p:.12}) - excess({p:-.12})) < 1e-9);
  });
}
