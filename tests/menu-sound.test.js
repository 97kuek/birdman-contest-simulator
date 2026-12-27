import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { menuCue, flightStart, menuSounds } from '../src/presentation/menu-cues.js';

function sound(id, props = {}) {
  return menuCue({ id, dataset: {}, closest: () => null, matches: query => query.split(', ').includes('#'+id), ...props });
}

test('機体を送る向きは左右の定位でもモノラルでの音の高さでも区別できる', () => {
  const prev = sound('aircraft-prev'), next = sound('aircraft-next');
  assert.ok(prev[3] < 0 && next[3] > 0);
  assert.ok(prev[2] < next[2]);
});

test('選択・スタート・視点移動は別の素材を使い、再挑戦はスタートと同じ合図', () => {
  const cues = [sound('aircraft-next'), sound('launch'), sound('', {dataset:{view:'pilot'}})];
  const files = new Set(cues.map(([name]) => name));
  assert.equal(files.size, 3);
  for (const name of files) assert.ok(existsSync(new URL('../assets/sound/' + name + '.mp3', import.meta.url)));
  assert.deepEqual(sound('retry'), sound('launch'));
  assert.equal(sound('design-fly'),null);
  assert.equal(sound('',{matches:q=>q==='[data-launch]'}),null);
});

test('再生・メニューを開く・設定オンは逆操作より高い音で知らせる', () => {
  const play = state => sound('replay-play', {dataset:{state}});
  const menu = expanded => sound('camera-hud-toggle', {getAttribute: () => String(expanded)});
  const toggle = checked => sound('menu-music', {type:'checkbox', checked});
  assert.ok(play('play')[2] > play('pause')[2]);
  assert.ok(menu(false)[2] > menu(true)[2]);
  assert.ok(toggle(true)[2] > toggle(false)[2]);
});

test('操縦や連続入力、発進専用の合図にメニュー音を重ねない', () => {
  for (const selector of ['#touch-controls', '#pedal-controls', '#confirm-heading', '[type=range]']) {
    assert.equal(sound('', {closest: list => list.split(', ').includes(selector)}), null);
  }
  assert.equal(sound('pilot-name', {tagName:'INPUT', type:'text'}), null);
  assert.equal(sound('launch', {disabled:true}), null);
});

test('対戦と単独飛行、選択変更、戻る操作は画面をまたいでも同じ音', () => {
  assert.equal(sound('',{matches: query => query===flightStart}), sound('launch'));
  assert.equal(sound('choose-glider'),menuSounds.open);
  assert.equal(sound('choose-powered'),menuSounds.open);
  assert.equal(sound('division-back'),menuSounds.back);
  assert.equal(sound('mode-rings',{type:'radio'}),sound('difficulty',{tagName:'SELECT'}));
  assert.equal(sound('return-to-setup'),sound('replay-close'));
  assert.equal(sound('create-glider',{matches: q=>q==='[aria-haspopup=dialog]'}),sound('redesign',{matches:q=>q==='[aria-haspopup=dialog]'}));
  assert.equal(sound('design-plus'),sound('zoom-in'));
  assert.equal(sound('design-trim'),null);
  assert.equal(sound('',{dataset:{key:'span'},matches:q=>q==='.design-handle'}),null);
  for (const [file] of Object.values(menuSounds)) assert.ok(existsSync(new URL('../assets/sound/'+file+'.mp3',import.meta.url)));
});
