import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  clipWeaponSweepToHitWindow,
  sweptBladeIntersectsCapsule,
} from '../src/game/SwordHitDetection.ts';

const pose = (x) => ({
  hilt: new THREE.Vector3(x, 0.5, 0),
  tip: new THREE.Vector3(x, 0.5, -1),
});
const target = {
  start: new THREE.Vector3(0, 0.1, -0.5),
  end: new THREE.Vector3(0, 0.9, -0.5),
  radius: 0.35,
};

assert.equal(sweptBladeIntersectsCapsule({
  previous: pose(-2),
  current: pose(2),
}, target), true, 'the sweep catches an enemy between frame endpoints');

assert.equal(sweptBladeIntersectsCapsule({
  previous: pose(2),
  current: pose(3),
}, target), false, 'a distant blade sweep does not hit');

const frameSweep = clipWeaponSweepToHitWindow(
  pose(-2),
  pose(2),
  0,
  1,
  0.4,
  0.6,
);
assert.ok(frameSweep, 'an overlapping frame is clipped to the active window');
assert.equal(sweptBladeIntersectsCapsule(frameSweep, target), true);

const outsideWindow = clipWeaponSweepToHitWindow(
  pose(-2),
  pose(2),
  0,
  1,
  0.7,
  0.9,
);
assert.ok(outsideWindow);
assert.equal(sweptBladeIntersectsCapsule(outsideWindow, target), false,
  'motion before the active hit window cannot register a hit');

assert.equal(clipWeaponSweepToHitWindow(
  pose(-2),
  pose(2),
  0,
  0.05,
  0.1,
  0.3,
), null, 'frames outside the active window are ignored');

console.log('Sword hit detection checks passed.');
