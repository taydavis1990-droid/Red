import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

const server = await createServer({
  configFile: './vite.config.ts',
  server: { middlewareMode: true },
  appType: 'custom',
  ssr: { noExternal: ['@dimforge/rapier3d-compat'] },
});

try {
  const [{ Game }, RAPIER] = await Promise.all([
    server.ssrLoadModule('/src/game/Game.ts'),
    server.ssrLoadModule('@dimforge/rapier3d-compat'),
  ]);
  await RAPIER.init();

  const runAttack = (bladePose, selectTarget = true) => {
    const target = {
      collider: { handle: 17 },
      displayName: 'Test enemy',
      height: 1.8,
      health: 100,
      mood: 'hostile',
      model: { position: new THREE.Vector3(0, 0, -1) },
      weaponHitCapsule: {
        start: new THREE.Vector3(0, 0.1, -1),
        end: new THREE.Vector3(0, 0.9, -1),
        radius: 0.35,
      },
      weaponHitCapsules: [{
        start: new THREE.Vector3(0, 0.1, -1),
        end: new THREE.Vector3(0, 0.9, -1),
        radius: 0.35,
      }],
      takeDamage(damage) {
        this.health -= damage;
      },
    };
    const player = {
      blocking: false,
      isDodging: false,
      isHitReacting: false,
      health: 100,
      model: { position: new THREE.Vector3() },
      cameraManager: { triggerCombatImpact() {} },
      weaponBladePose: () => bladePose,
    };
    const game = Object.create(Game.prototype);
    let targetSelectionCount = 0;
    const notices = [];
    Object.assign(game, {
      player,
      creatures: { creatures: [target] },
      pendingAttack: {
        damage: 20,
        sequence: 0,
        heavy: false,
        elapsed: 0,
        hitStart: 0.05,
        hitEnd: 0.12,
        previousPose: bladePose,
        useWeaponSweep: true,
        legacyTarget: null,
        legacyResolved: false,
        hitCreatures: new Set(),
      },
      lastRegisteredHitCount: 0,
      lastAttackElapsed: 0,
      lastMeleeDebug: {
        attack: 'light',
        weapon: 'Test sword',
        hitWindow: 'inactive',
        previousPose: bladePose,
        currentPose: bladePose,
        target: 'none',
        collider: 'none',
        result: 'Waiting for active hit window.',
        damageSubmitted: 0,
        healthBefore: null,
        healthAfter: null,
      },
      ui: { toastMessage: (message) => notices.push(message) },
      addEruptionCharge() {},
      spawnHitEffect() {},
      selectLegacyMeleeTarget() {
        targetSelectionCount += 1;
        return selectTarget ? target : null;
      },
      getMeleeHitDirection() {
        return { direction: new THREE.Vector3(0, 0, -1), reason: 'test target accepted' };
      },
    });

    game.updatePendingAttack(0.15);
    return { target, game, notices, targetSelectionCount };
  };

  const distantPose = {
    hilt: new THREE.Vector3(10, 0.5, 0),
    tip: new THREE.Vector3(10, 0.5, -1),
  };
  const missedSweep = runAttack(distantPose);
  assert.equal(missedSweep.target.health, 80,
    'a close, valid fallback target takes damage when the blade sweep misses');
  assert.equal(missedSweep.targetSelectionCount, 1,
    'fallback target selection runs during the active hit window');
  assert.match(missedSweep.game.lastMeleeDebug.result, /Accepted/,
    'combat diagnostics report the fallback damage as accepted');
  assert.equal(missedSweep.notices.length, 1,
    'a successful fallback hit reports damage instead of a miss');

  const missingPose = runAttack(null);
  assert.equal(missingPose.target.health, 80,
    'the active hit window can still connect if the animated blade pose is unavailable');
  assert.equal(missingPose.targetSelectionCount, 1);

  const noTarget = runAttack(distantPose, false);
  assert.equal(noTarget.target.health, 100,
    'attacks do not damage enemies when no valid fallback target is selected');
  assert.match(noTarget.notices.at(-1), /Miss/,
    'an attack with no valid target is still reported as a miss');

  const world = new RAPIER.World(new RAPIER.Vector3(0, -9.81, 0));
  const playerBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0.9, 0),
  );
  const playerCollider = world.createCollider(
    RAPIER.ColliderDesc.capsule(0.52, 0.38),
    playerBody,
  );
  const enemyBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0.64, -3.1),
  );
  enemyBody.userData = { kind: 'creature', label: 'Nearby Wolf' };
  const enemyCollider = world.createCollider(
    RAPIER.ColliderDesc.capsule(0.26, 0.38),
    enemyBody,
  );
  const enemy = {
    collider: enemyCollider,
    displayName: 'Nearby Wolf',
    height: 1.35,
    health: 62,
    maxHealth: 62,
    mood: 'hostile',
    model: { position: new THREE.Vector3(0, 0, -3.1) },
    weaponHitCapsule: {
      start: new THREE.Vector3(0, 0.38, -3.1),
      end: new THREE.Vector3(0, 0.9, -3.1),
      radius: 0.38,
    },
    weaponHitCapsules: [{
      start: new THREE.Vector3(0, 0.38, -3.1),
      end: new THREE.Vector3(0, 0.9, -3.1),
      radius: 0.38,
    }],
    takeDamage(damage) {
      this.health -= damage;
    },
  };
  const realPlayer = {
    blocking: false,
    isDodging: false,
    isHitReacting: false,
    health: 100,
    character: { equipment: ['Worn sword'] },
    collider: playerCollider,
    model: { position: new THREE.Vector3() },
    cameraManager: { yaw: 0, triggerCombatImpact() {} },
    weaponBladePose: () => distantPose,
  };
  const realGame = Object.create(Game.prototype);
  const realNotices = [];
  Object.assign(realGame, {
    player: realPlayer,
    physics: world,
    creatures: { creatures: [enemy] },
    pendingAttack: {
      damage: 20,
      sequence: 0,
      heavy: false,
      elapsed: 0,
      hitStart: 0.05,
      hitEnd: 0.12,
      previousPose: distantPose,
      useWeaponSweep: true,
      legacyTarget: null,
      legacyResolved: false,
      hitCreatures: new Set(),
    },
    lastRegisteredHitCount: 0,
    lastAttackElapsed: 0,
    lastMeleeDebug: {
      attack: 'light',
      weapon: 'Worn sword',
      hitWindow: 'inactive',
      previousPose: distantPose,
      currentPose: distantPose,
      target: 'none',
      collider: 'none',
      result: 'Waiting for active hit window.',
      damageSubmitted: 0,
      healthBefore: null,
      healthAfter: null,
    },
    ui: { toastMessage: (message) => realNotices.push(message) },
    addEruptionCharge() {},
    spawnHitEffect() {},
  });
  try {
    world.step();
    assert.ok(realGame.selectLegacyMeleeTarget() === enemy,
      'the runtime reach, facing, and Rapier line-of-sight filters accept an enemy 3.1 m ahead');
    realGame.updatePendingAttack(0.15);
    assert.equal(enemy.health, enemy.maxHealth - 20,
      'a missed blade sweep damages a nearby hostile through runtime hit filters');
    assert.match(realGame.lastMeleeDebug.result, /Accepted/,
      'the runtime diagnostics record the hostile as hit');
    assert.match(realNotices.at(-1), /Nearby Wolf/,
      'the runtime shows a successful hit notification');
  } finally {
    world.free();
  }

  console.log('Melee target fallback checks passed.');
} finally {
  await server.close();
}
