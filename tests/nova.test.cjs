'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { defaults, normalize, sceneFor, lyricClock, seekTime, nextOrder } = require('../Web/nova.js');

test('invalid preferences restore defaults and a complete, unique dock', () => {
  assert.deepEqual(normalize(null), defaults);
  assert.deepEqual(normalize({ theme: 'constructor', scene: '', offset: '100', order: ['library', 'unknown', 'library'] }),
    { ...defaults, order: ['library', 'home', 'search'] });
  assert.equal(normalize({ offset: 6000 }).offset, 1000);
  assert.equal(normalize({ offset: -131 }).offset, -150);
  assert.equal(normalize({ motion: false }).motion, false);
});
test('reordering preserves destinations and respects both edges', () => {
  assert.deepEqual(nextOrder(defaults.order, 'library', -1), ['home', 'library', 'search']);
  assert.deepEqual(nextOrder(defaults.order, 'library', 1), defaults.order);
  assert.deepEqual(nextOrder(defaults.order, 'other', -1), defaults.order);
});
test('automatic scenes are stable and explicit scenes remain selectable', () => {
  const songs = ['song0', 'song1', 'song2', 'song3', 'song4'];
  assert.ok(new Set(songs.map(id => sceneFor('shuffle', id))).size > 1);
  assert.equal(sceneFor('shuffle', 'song5'), sceneFor('shuffle', 'song5'));
  assert.equal(sceneFor('off', 'song5'), 'off');
  assert.equal(sceneFor('pulsar', 'song5'), 'pulsar');
  assert.equal(sceneFor('bad', 'song5'), defaults.scene);
});
test('lyric display and seek use inverse offsets and clamp bounds', () => {
  for (const offset of [-1000, -50, 0, 150, 1000]) {
    assert.ok(Math.abs(lyricClock(seekTime(3.5, offset, 120), offset) - 3.5) < 1e-9);
  }
  assert.equal(seekTime(0.1, -500, 100), 0);
  assert.equal(seekTime(40, 1000, 40.5), 40.5);
});
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
test('the update keeps Orbit device identifiers and Nova keeps its own workflow', () => {
  const project = read('project.yml');
  assert.match(project, /PRODUCT_BUNDLE_IDENTIFIER: app\.orbit\.test$/m);
  assert.match(project, /PRODUCT_BUNDLE_IDENTIFIER: app\.orbit\.test\.widget$/m);
  assert.match(project, /CFBundleDisplayName: Orbit Nova/);
  assert.match(project, /CFBundleShortVersionString: "3\.0\.3"/);
  assert.match(project, /CFBundleVersion: "43"/);
  assert.match(project, /\[app\.orbit\.sync\]/);
  for (const file of ['Entitlements/Orbit.entitlements', 'Entitlements/OrbitWidget.entitlements', 'Shared/NowPlaying.swift']) {
    assert.match(read(file), /group\.app\.orbit\.test/);
    assert.doesNotMatch(read(file), /group\.app\.orbit\.nova/);
  }
  assert.match(read('Orbit/BackgroundSync.swift'), /"app\.orbit\.sync"/);
  assert.match(read('Web/index.html'), /nova\.js"><\/script>\s*<script src="app\.js"/);
  assert.match(read('.github/workflows/build-nova.yml'), /branches: \[experiment\/orbit-nova\]/);
});
