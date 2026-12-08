import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

const server = await createServer({
  configFile: './vite.config.ts',
  server: { middlewareMode: true },
  appType: 'custom',
});

let RAPIER;
const physicsWorld = () => new RAPIER.World(new RAPIER.Vector3(0, -9.81, 0));

try {
  const [
    rapier,
    { CameraManager },
    { Creature },
    { DRAGON_BOSSES },
    { sweptBladeIntersectsCapsule },
  ] = await Promise.all([
    server.ssrLoadModule('@dimforge/rapier3d-compat'),
    server.ssrLoadModule('/src/player/CameraManager.ts'),
    server.ssrLoadModule('/src/creatures/Creature.ts'),
    server.ssrLoadModule('/src/creatures/CreatureAssetConfig.ts'),
    server.ssrLoadModule('/src/game/SwordHitDetection.ts'),
  ]);
  RAPIER = rapier;
  await RAPIER.init();

  for (const boss of DRAGON_BOSSES) {
    const world = physicsWorld();
    const material = new THREE.MeshStandardMaterial({ color: 0x77776b });
    const assets = { materials: { wolf: material, deer: material, bear: material } };
    const creature = new Creature(
      'bear',
      new THREE.Vector3(0, 0, -0.5),
      world,
      assets,
      () => 0,
      boss,
    );
    try {
      const capsule = creature.weaponHitCapsule;
      assert.ok(capsule.end.y - capsule.start.y > boss.modelHeight * 0.4,
        `${boss.name} exposes a melee volume through its torso (${capsule.start.y.toFixed(2)}-${capsule.end.y.toFixed(2)}).`);
      assert.ok(capsule.radius >= boss.modelHeight * 0.12,
        `${boss.name} melee volume scales with the rendered body.`);
      const sweep = {
        previous: {
          hilt: new THREE.Vector3(-0.9, 2.2, -0.5),
          tip: new THREE.Vector3(-0.9, 2.2, -1.5),
        },
        current: {
          hilt: new THREE.Vector3(0.9, 2.2, -0.5),
          tip: new THREE.Vector3(0.9, 2.2, -1.5),
        },
      };
      assert.equal(sweptBladeIntersectsCapsule(sweep, capsule), true,
        `${boss.name} can be hit by a third-person sword-height sweep.`);

      creature.visualRig.model.position.y = 2.25;
      const flyingCapsule = creature.weaponHitCapsule;
      assert.ok(flyingCapsule.start.y >= capsule.start.y + 2.24,
        `${boss.name} melee volume follows its flying visual rig.`);
      assert.equal(sweptBladeIntersectsCapsule({
        previous: {
          hilt: new THREE.Vector3(-0.9, 3.2, -0.5),
          tip: new THREE.Vector3(-0.9, 3.2, -1.5),
        },
        current: {
          hilt: new THREE.Vector3(0.9, 3.2, -0.5),
          tip: new THREE.Vector3(0.9, 3.2, -1.5),
        },
      }, flyingCapsule), true, `${boss.name} remains hittable while flying.`);
    } finally {
      creature.dispose();
      world.free();
      material.dispose();
    }
  }

  const makeCamera = (kind, label) => {
    const world = physicsWorld();
    const playerBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const playerCollider = world.createCollider(
      RAPIER.ColliderDesc.capsule(0.52, 0.38),
      playerBody,
    );
    const blocker = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, 2.03, 2.4),
    );
    blocker.userData = { kind, label };
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.7, 0.7, 0.35), blocker);
    world.step();
    const camera = new THREE.PerspectiveCamera(68, 1, 0.1, 400);
    const manager = new CameraManager(camera, world, playerCollider.handle);
    manager.update(new THREE.Group(), 0, 0, 1 / 60);
    return { world, camera, manager };
  };

  for (const kind of ['boss', 'creature']) {
    const { world, camera, manager } = makeCamera(kind, `${kind} collider`);
    try {
      assert.equal(manager.lastObstruction, null,
        `the third-person camera ignores ${kind} colliders instead of zooming in.`);
      const cameraDistance = camera.position.distanceTo(new THREE.Vector3(0, 1.05, 0));
      assert.ok(cameraDistance > 4.8 && cameraDistance < 5.1,
        `the camera keeps a closer, consistent follow distance around ${kind} colliders.`);
    } finally {
      world.free();
    }
  }

  const { world, camera, manager } = makeCamera('environment', 'Stone wall');
  try {
    assert.equal(manager.lastObstruction?.label, 'Stone wall',
      'the third-person camera still detects world geometry.');
    assert.ok(camera.position.distanceTo(new THREE.Vector3(0, 1.05, 0)) < 4.7,
      'the camera still moves forward to avoid solid environmental obstacles.');
  } finally {
    world.free();
  }

  console.log('Dragon melee hit-volume and third-person camera checks passed.');
} finally {
  await server.close();
}
