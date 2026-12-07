import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  staircaseStep,
  staircaseTop,
  TOWER_STAIRCASE,
} from '../src/world/TowerStaircaseLayout.ts';

const first = staircaseStep(0, 2);
const second = staircaseStep(1, 2);
const last = staircaseStep(TOWER_STAIRCASE.stepCount - 1, 2);
const top = staircaseTop(2);

assert.ok(second.x > first.x, 'each tread advances along the staircase');
assert.ok(second.y > first.y, 'each tread rises toward the upper landing');
assert.ok(Math.abs((second.y - first.y) - TOWER_STAIRCASE.stepRise) < 1e-9, 'tread rise is consistent');
assert.ok(top.x > last.x && top.y === 2 + TOWER_STAIRCASE.stepCount * TOWER_STAIRCASE.stepRise,
  'the upper landing follows the final tread at the correct elevation');
assert.throws(() => staircaseStep(TOWER_STAIRCASE.stepCount, 0), RangeError, 'out-of-range treads are rejected');

const gameSource = fs.readFileSync('src/game/Game.ts', 'utf8');
const worldSource = fs.readFileSync('src/world/World.ts', 'utf8');
assert.ok(!gameSource.includes('pendingBossReturn'), 'boss completion no longer forces a hub return');
assert.ok(worldSource.includes('Staircase to Floor'), 'unlocked floor progression has staircase exits');

console.log('Tower staircase layout and progression checks passed.');
