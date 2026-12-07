import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { createServer } from 'vite';

globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });

const server = await createServer({
  configFile: './vite.config.ts',
  server: { middlewareMode: true },
  appType: 'custom',
});

const readAsset = (assetPath) => {
  const relativePath = assetPath.replace(/^\/+/, '');
  const candidates = [
    path.resolve(relativePath),
    path.resolve('public', relativePath),
  ];
  const filePath = candidates.find((candidate) => fs.existsSync(candidate));
  assert.ok(filePath, `Could not find configured asset "${assetPath}".`);
  return fs.readFileSync(filePath);
};

const parseModel = async (assetPath) => {
  const bytes = readAsset(assetPath);
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
      resolve,
      reject,
    );
  });
};

const rigs = [];
try {
  const [
    { CHARACTER_CLASSES, EQUIPPABLE_WEAPONS, getPlayableWeapons },
    { GRAB3D_DWARF, PATCH_ANIMATED_KNIGHT },
    { ElfMageRig },
    { attachWeaponMount, createWeaponMount, filterWeaponVariant, getWeaponGripPlacement },
  ] = await Promise.all([
    server.ssrLoadModule('/src/player/WeaponConfig.ts'),
    server.ssrLoadModule('/src/actors/CharacterAssetConfig.ts'),
    server.ssrLoadModule('/src/actors/ElfMageRig.ts'),
    server.ssrLoadModule('/src/player/WeaponMount.ts'),
  ]);
  const [humanGltf, dwarfGltf, elfGltf] = await Promise.all([
    parseModel(`public/${PATCH_ANIMATED_KNIGHT.path}`),
    parseModel(`public/${GRAB3D_DWARF.path}`),
    parseModel('elf-rigged.glb'),
  ]);

  const createNormalizedRig = (gltf, targetHeight) => {
    const scene = clone(gltf.scene);
    scene.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(scene);
    const sourceHeight = bounds.max.y - bounds.min.y;
    assert.ok(Number.isFinite(sourceHeight) && sourceHeight > 0, 'Character has valid model bounds.');
    scene.position.y = -bounds.min.y;
    const model = new THREE.Group();
    model.scale.setScalar(targetHeight / sourceHeight);
    model.add(scene);
    model.updateMatrixWorld(true);
    return model;
  };

  const humanRig = createNormalizedRig(humanGltf, PATCH_ANIMATED_KNIGHT.targetHeight);
  const dwarfRig = createNormalizedRig(dwarfGltf, GRAB3D_DWARF.targetHeight);
  const elfRig = new ElfMageRig(
    { scene: clone(elfGltf.scene), animations: elfGltf.animations },
    1.72,
    { releaseModel() {} },
  );
  rigs.push(elfRig);

  const playable = [
    {
      label: 'Knight',
      rig: humanRig,
      socket: humanRig.getObjectByName('hand_R'),
      weapons: getPlayableWeapons('knight', 'Human'),
    },
    {
      label: 'Dwarf',
      rig: dwarfRig,
      socket: dwarfRig.getObjectByName('RightHand'),
      weapons: getPlayableWeapons('knight', 'Dwarf'),
    },
    {
      label: 'Elf Mage',
      rig: elfRig.model,
      socket: elfRig.weaponSocket,
      weapons: getPlayableWeapons('mage', 'Elf'),
    },
  ];
  assert.equal(CHARACTER_CLASSES.find(({ id }) => id === 'knight')?.available, true);
  assert.equal(playable[0].weapons.length, 24, 'Knight has 24 equippable weapons.');
  assert.equal(playable[1].weapons.length, 24, 'Dwarf has the Knight weapon set.');
  assert.deepEqual(playable[2].weapons.map(({ displayName }) => displayName), ['Crystal Staff']);
  assert.ok(playable.every(({ socket }) => socket), 'Each playable character has its weapon socket.');

  const modelsByPath = new Map();
  for (const { weapons } of playable) {
    for (const weapon of weapons) {
      if (!modelsByPath.has(weapon.path)) {
        modelsByPath.set(weapon.path, await parseModel(weapon.path));
      }
    }
  }

  let checked = 0;
  for (const character of playable) {
    const socket = character.socket;
    assert.ok(socket, `${character.label} has a weapon socket.`);
    for (const weapon of character.weapons) {
      const scene = clone(modelsByPath.get(weapon.path).scene);
      assert.ok(
        filterWeaponVariant(scene, weapon.meshNamePrefix) > 0,
        `${weapon.displayName} has meshes for its configured variant.`,
      );
      const mount = createWeaponMount(scene, weapon.attachment);
      const placement = getWeaponGripPlacement(character.rig, socket, weapon.attachment);
      if (weapon.attachment.socketName === 'ElfWeaponSocket') {
        assert.ok(placement.position.length() > 0.01,
          'The Crystal Staff grip is offset from the Elf helper socket to the palm center.');
      }
      mount.root.quaternion.setFromUnitVectors(mount.gripToTip, placement.direction);
      mount.root.position.copy(placement.position);

      const palmPosition = placement.position.clone().applyMatrix4(socket.matrixWorld);
      attachWeaponMount(mount, socket);
      character.rig.updateWorldMatrix(true, true);
      const mountedGripPosition = mount.root.getWorldPosition(new THREE.Vector3());
      assert.ok(
        mountedGripPosition.distanceTo(palmPosition) < 1e-4,
        `${weapon.displayName} grip is positioned at the ${character.label}'s palm.`,
      );
      const mountedDirection = mount.gripToTip.clone()
        .applyQuaternion(mount.root.quaternion)
        .normalize();
      assert.ok(
        mountedDirection.angleTo(placement.direction) < 1e-5,
        `${weapon.displayName} points along the ${character.label}'s hand.`,
      );
      assert.ok(Number.isFinite(mount.worldScale) && mount.worldScale > 0,
        `${weapon.displayName} has a valid mounted scale.`);
      mount.root.removeFromParent();
      checked++;
    }
  }

  assert.equal(checked, 49, 'All playable weapon/race combinations are checked.');
  console.log(`Weapon mount checks passed for ${checked} character/weapon combinations.`);
} finally {
  rigs.forEach((rig) => rig.dispose());
  await server.close();
}
