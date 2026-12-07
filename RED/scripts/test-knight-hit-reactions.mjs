import assert from 'node:assert/strict';
import * as THREE from 'three';
import { calculateHitReactionPose } from '../src/player/HitReaction.ts';

const front = calculateHitReactionPose(new THREE.Vector3(0, 0, 1), false);
const rear = calculateHitReactionPose(new THREE.Vector3(0, 0, -1), false);
const left = calculateHitReactionPose(new THREE.Vector3(-1, 0, 0), false);
const right = calculateHitReactionPose(new THREE.Vector3(1, 0, 0), false);
const heavy = calculateHitReactionPose(new THREE.Vector3(0, 0, 1), true);

assert.ok(front.pitch < 0, 'front impacts recoil backward');
assert.ok(rear.pitch > 0, 'rear impacts pitch forward');
assert.ok(left.roll < 0, 'left-side impacts react toward the right');
assert.ok(right.roll > 0, 'right-side impacts react toward the left');
assert.ok(heavy.duration > front.duration, 'heavy impacts recover more slowly');
assert.ok(Math.abs(heavy.pitch) > Math.abs(front.pitch), 'heavy impacts have a stronger recoil');

console.log('Knight directional hit-reaction checks passed.');
