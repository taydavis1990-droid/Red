import assert from 'node:assert/strict';
import fs from 'node:fs';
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

const loadGltf = async (path) => {
  const bytes = fs.readFileSync(path);
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
      resolve,
      reject,
    );
  });
};

const loadedRigs = [];
try {
  const [
    { PATCH_ANIMATED_KNIGHT, GRAB3D_DWARF },
    { GLTFCharacterRig },
    { createDwarfCombatAnimations },
    { EQUIPPABLE_WEAPONS },
    { attachWeaponMount, createOffHandGripTarget, createWeaponMount, filterWeaponVariant, getWeaponGripPlacement },
  ] = await Promise.all([
    server.ssrLoadModule('/src/actors/CharacterAssetConfig.ts'),
    server.ssrLoadModule('/src/actors/GLTFCharacterRig.ts'),
    server.ssrLoadModule('/src/actors/DwarfCombatAnimations.ts'),
    server.ssrLoadModule('/src/player/WeaponConfig.ts'),
    server.ssrLoadModule('/src/player/WeaponMount.ts'),
  ]);
  const twoHandedWeapons = Object.values(EQUIPPABLE_WEAPONS)
    .filter((weapon) => weapon.handedness === 'two-handed');
  assert.ok(twoHandedWeapons.length > 0);
  assert.ok(twoHandedWeapons.every((weapon) => weapon.twoHandGripSupported),
    'all axes and greatswords advertise two-hand grip support');
  assert.ok(
    Object.values(EQUIPPABLE_WEAPONS)
      .filter((weapon) => weapon.handedness === 'one-handed')
      .every((weapon) => !weapon.twoHandGripSupported),
    'one-handed weapons do not pull the support hand onto the grip',
  );

  const knightGltf = await loadGltf(
    'public/assets/characters/patch-knight/animatedKnightInPlateArmour.glb',
  );
  const knightPayload = JSON.parse(fs.readFileSync(
    'public/assets/animations/quaternius/knight-combat-clips.json',
    'utf8',
  ));
  const knightClips = knightPayload.clips.map((clip) => THREE.AnimationClip.parse(clip));
  const knight = new GLTFCharacterRig(
    { scene: clone(knightGltf.scene), animations: knightGltf.animations },
    PATCH_ANIMATED_KNIGHT,
    { releaseModel() {} },
    knightClips,
  );
  loadedRigs.push(knight);

  const dwarfGltf = await loadGltf(
    'public/assets/characters/races/dwarf-rigged-75k.glb',
  );
  const dwarf = new GLTFCharacterRig(
    { scene: clone(dwarfGltf.scene), animations: dwarfGltf.animations },
    GRAB3D_DWARF,
    { releaseModel() {} },
    createDwarfCombatAnimations(dwarfGltf.scene),
  );
  loadedRigs.push(dwarf);

  const twoHandedTestWeapons = [
    twoHandedWeapons.find((weapon) => weapon.category === 'greatsword'),
    twoHandedWeapons.find((weapon) => weapon.category === 'axe'),
  ];
  assert.ok(twoHandedTestWeapons.every((weapon) => weapon));

  for (const [label, rig, names] of [
    ['Knight', knight, ['upperarm_L', 'forearm_L', 'hand_L', 'hand_R']],
    ['Dwarf', dwarf, ['LeftArm', 'LeftForeArm', 'LeftHand', 'RightHand']],
  ]) {
    const [upperArmName, forearmName, handName, weaponHandName] = names;
    const upperArm = rig.model.getObjectByName(upperArmName);
    const forearm = rig.model.getObjectByName(forearmName);
    const supportHand = rig.model.getObjectByName(handName);
    const weaponHand = rig.model.getObjectByName(weaponHandName);
    assert.ok(upperArm instanceof THREE.Bone, `${label} has a support upper-arm bone`);
    assert.ok(forearm instanceof THREE.Bone, `${label} has a support forearm bone`);
    assert.ok(supportHand instanceof THREE.Bone, `${label} has a support hand bone`);
    assert.ok(weaponHand instanceof THREE.Bone, `${label} has a weapon hand bone`);

    for (const weapon of twoHandedTestWeapons) {
      const weaponGltf = await loadGltf(`public/${weapon.path}`);
      filterWeaponVariant(weaponGltf.scene, weapon.meshNamePrefix);
      const mount = createWeaponMount(weaponGltf.scene, weapon.attachment);
      const placement = getWeaponGripPlacement(rig.model, weaponHand, weapon.attachment);
      mount.root.quaternion.setFromUnitVectors(mount.gripToTip, placement.direction);
      mount.root.position.copy(placement.position);
      attachWeaponMount(mount, weaponHand);
      const gripTarget = createOffHandGripTarget(mount, weapon.attachment.gripOffset);
      assert.ok(gripTarget.position.clone().normalize()
        .dot(mount.gripToTip.clone().normalize()) < -0.999,
      `${weapon.displayName} off-hand target is placed toward the grip end.`);
      rig.setTwoHandGripTarget(null);
      for (let frame = 0; frame < 60; frame++) {
        rig.update(1 / 60, 0, false, false, false, false, false, false);
      }
      const weaponForearm = weaponHand.parent;
      const weaponUpperArm = weaponForearm.parent;
      const baselineRightUpper = weaponUpperArm.quaternion.clone();
      const baselineRightForearm = weaponForearm.quaternion.clone();
      rig.setTwoHandGripTarget(gripTarget);

      const assertGripAligned = (label) => {
        rig.model.updateWorldMatrix(true, true);
        const actualGripPosition = supportHand.getWorldPosition(new THREE.Vector3());
        const expectedGripPosition = gripTarget.getWorldPosition(new THREE.Vector3());
        const gripGap = actualGripPosition.distanceTo(expectedGripPosition);
        const shoulderPosition = upperArm.getWorldPosition(new THREE.Vector3());
        const elbowPosition = forearm.getWorldPosition(new THREE.Vector3());
        const wristPosition = supportHand.getWorldPosition(new THREE.Vector3());
        const reach = shoulderPosition.distanceTo(elbowPosition)
          + elbowPosition.distanceTo(wristPosition);
        const targetDistance = shoulderPosition.distanceTo(expectedGripPosition);
        assert.ok(gripGap < 0.04,
          `${weapon.displayName} support hand stays on the grip at ${label} ` +
          `(gap ${gripGap.toFixed(3)} m, reach ${reach.toFixed(3)} m, ` +
          `target ${targetDistance.toFixed(3)} m).`);
      };

      rig.update(1 / 60, 0, false, false, false, false, false, false);
      assertGripAligned(`${label} idle`);
      assert.ok(baselineRightUpper.angleTo(weaponUpperArm.quaternion) < 1.2,
        `${label} keeps the weapon arm in a natural range.`);
      assert.ok(baselineRightForearm.angleTo(weaponForearm.quaternion) < 0.15,
        `${label} preserves the weapon forearm pose.`);
      if (label === 'Dwarf') {
        assert.ok(gripTarget.getWorldPosition(new THREE.Vector3()).y
          < upperArm.getWorldPosition(new THREE.Vector3()).y,
        'Dwarf off-hand grip remains below shoulder height.');
      }
      if (weapon.displayName === 'Buster Sword') {
        const characterForward = new THREE.Vector3(0, 0, 1)
          .applyQuaternion(rig.model.getWorldQuaternion(new THREE.Quaternion()));
        const bladeDirection = mount.gripToTip.clone()
          .applyQuaternion(mount.root.getWorldQuaternion(new THREE.Quaternion()));
        assert.ok(bladeDirection.dot(characterForward) > 0,
          `${label} Buster Sword blade points forward.`);
      }
      rig.update(1 / 30, 1, false, false, false, false, false, false);
      assertGripAligned(`${label} walking`);
      rig.update(1 / 30, 1, true, false, false, false, false, false);
      assertGripAligned(`${label} sprinting`);
      for (let sequence = 0; sequence < 3; sequence++) {
        for (let frame = 0; frame < 12; frame++) {
          rig.update(1 / 30, sequence === 0 ? 0 : 1, false, true, false, false, false, false, sequence);
          assertGripAligned(`${label} attack ${sequence}, frame ${frame}`);
        }
      }

      rig.setTwoHandGripTarget(null);
      rig.update(1 / 60, 0, false, false, false, false, false, false);
      mount.root.removeFromParent();
    }
  }

  console.log('Knight and Dwarf two-hand grip checks passed.');
} finally {
  loadedRigs.forEach((rig) => rig.dispose());
  await server.close();
}
