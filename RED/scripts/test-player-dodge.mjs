import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  dodgeTravelFraction,
  getDodgeDirection,
  isDodgeInvulnerable,
  PLAYER_DODGE_CONFIG,
} from '../src/player/DodgeConfig.ts';

assert.equal(getDodgeDirection({ x: 0, y: -1 }), 'forward');
assert.equal(getDodgeDirection({ x: 0, y: 1 }), 'backward');
assert.equal(getDodgeDirection({ x: -1, y: 0 }), 'left');
assert.equal(getDodgeDirection({ x: 1, y: 0 }), 'right');
assert.equal(getDodgeDirection({ x: 0.02, y: -0.02 }), 'backward', 'no-input dodge retreats');
assert.equal(getDodgeDirection({ x: -0.8, y: -0.4 }), 'left', 'diagonal input favors its stronger axis');

assert.equal(isDodgeInvulnerable(0), true);
assert.equal(isDodgeInvulnerable(PLAYER_DODGE_CONFIG.invulnerabilityDuration - 0.001), true);
assert.equal(isDodgeInvulnerable(PLAYER_DODGE_CONFIG.invulnerabilityDuration), false);
assert.equal(isDodgeInvulnerable(0.9), false, 'invulnerability ends well before the full dodge duration');

for (const direction of Object.keys(PLAYER_DODGE_CONFIG.directions)) {
  const config = PLAYER_DODGE_CONFIG.directions[direction];
  assert.ok(config.duration > 0 && config.distance > 0, `${direction} has a positive duration and distance`);
  assert.ok(config.duration + PLAYER_DODGE_CONFIG.recoveryCooldown > config.duration,
    `${direction} cooldown includes a recovery period`);
  assert.ok(PLAYER_DODGE_CONFIG.staminaCost > 0, 'dodge requires stamina');
}

for (let index = 0; index < 100; index++) {
  assert.ok(
    dodgeTravelFraction((index + 1) / 100) >= dodgeTravelFraction(index / 100),
    'eased dodge travel never reverses direction',
  );
}
assert.equal(dodgeTravelFraction(0), 0);
assert.ok(Math.abs(dodgeTravelFraction(1) - 1) < 1e-12, 'dodge completes its configured distance');

const library = JSON.parse(fs.readFileSync('public/assets/animations/quaternius/knight-combat-clips.json', 'utf8'));
const clips = new Map(library.clips.map((clip) => [clip.name, clip.duration]));
assert.ok(Math.abs(clips.get('Dodge_Left') - 1.3) < 0.001);
assert.ok(Math.abs(clips.get('Dodge_Right') - 1.3) < 0.001);
assert.ok(Math.abs(clips.get('Roll') - 1.467) < 0.001);

const playerSource = fs.readFileSync('src/player/Player.ts', 'utf8');
const gameSource = fs.readFileSync('src/game/Game.ts', 'utf8');
assert.ok(playerSource.includes('this.controller.computeColliderMovement(this.collider, desired)'),
  'dodging uses the existing collision-aware character controller');
assert.ok(gameSource.includes('player.isInvulnerable'), 'damage rejection uses the limited dodge i-frame state');

console.log('Player dodge direction, timing, animation, stamina, and collision checks passed.');
