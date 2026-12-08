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

const getWeaponAxis = (weapon) => weapon.attachment.lengthDirection
  ? new THREE.Vector3(...weapon.attachment.lengthDirection).normalize()
  : new THREE.Vector3(
    Number(weapon.attachment.lengthAxis === 'x'),
    Number(weapon.attachment.lengthAxis === 'y'),
    Number(weapon.attachment.lengthAxis === 'z'),
  );

const getWeaponProjection = (scene, direction) => {
  const axis = direction.clone().transformDirection(scene.matrixWorld);
  let minimum = Infinity;
  let maximum = -Infinity;
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const positions = object.geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let index = 0; index < positions.count; index++) {
      point.fromBufferAttribute(positions, index).applyMatrix4(object.matrixWorld);
      const projection = point.dot(axis);
      minimum = Math.min(minimum, projection);
      maximum = Math.max(maximum, projection);
    }
  });
  return { axis, minimum, maximum, length: maximum - minimum };
};

const getEndCapArea = (scene, axis, minimum, maximum, end) => {
  const length = maximum - minimum;
  const threshold = end === 'min'
    ? minimum + length * 0.03
    : maximum - length * 0.03;
  const side = Math.abs(axis.x) < 0.9
    ? new THREE.Vector3(1, 0, 0)
    : new THREE.Vector3(0, 1, 0);
  side.addScaledVector(axis, -side.dot(axis)).normalize();
  const depth = new THREE.Vector3().crossVectors(axis, side).normalize();
  let sideMin = Infinity;
  let sideMax = -Infinity;
  let depthMin = Infinity;
  let depthMax = -Infinity;
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const positions = object.geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let index = 0; index < positions.count; index++) {
      point.fromBufferAttribute(positions, index).applyMatrix4(object.matrixWorld);
      const projection = point.dot(axis);
      if (end === 'min' ? projection > threshold : projection < threshold) continue;
      const sideProjection = point.dot(side);
      const depthProjection = point.dot(depth);
      sideMin = Math.min(sideMin, sideProjection);
      sideMax = Math.max(sideMax, sideProjection);
      depthMin = Math.min(depthMin, depthProjection);
      depthMax = Math.max(depthMax, depthProjection);
    }
  });
  return (sideMax - sideMin) * (depthMax - depthMin);
};

const loadedRigs = [];
try {
  const [
    { PATCH_ANIMATED_KNIGHT, GRAB3D_DWARF },
    { GLTFCharacterRig },
    { createDwarfCombatAnimations },
    { EQUIPPABLE_WEAPONS },
    {
      attachWeaponMount,
      createOffHandGripTarget,
      createWeaponMount,
      filterWeaponVariant,
      getWeaponGripPlacement,
      orientDwarfAxeTipUp,
    },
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

  const darkFantasyGreatswords = twoHandedWeapons.filter((weapon) =>
    weapon.category === 'greatsword' && weapon.path.startsWith('assets/weapons/dark-fantasy/'));
  const candidateAxes = [
    [1, 0, 0], [0, 1, 0], [0, 0, 1],
    [1, 1, 0], [1, -1, 0], [1, 0, 1], [1, 0, -1], [0, 1, 1], [0, 1, -1],
    [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
  ].map((axis) => new THREE.Vector3(...axis).normalize());
  for (const weapon of darkFantasyGreatswords) {
    const weaponGltf = await loadGltf(`public/${weapon.path}`);
    filterWeaponVariant(weaponGltf.scene, weapon.meshNamePrefix);
    weaponGltf.scene.updateWorldMatrix(true, true);
    const configuredProjection = getWeaponProjection(weaponGltf.scene, getWeaponAxis(weapon));
    const longestProjection = Math.max(...candidateAxes.map((axis) =>
      getWeaponProjection(weaponGltf.scene, axis).length));
    assert.ok(configuredProjection.length >= longestProjection * 0.95,
      `${weapon.displayName} uses its actual longitudinal mesh axis.`);

    const minEndArea = getEndCapArea(
      weaponGltf.scene,
      configuredProjection.axis,
      configuredProjection.minimum,
      configuredProjection.maximum,
      'min',
    );
    const maxEndArea = getEndCapArea(
      weaponGltf.scene,
      configuredProjection.axis,
      configuredProjection.minimum,
      configuredProjection.maximum,
      'max',
    );
    const hiltEnd = minEndArea > maxEndArea * 1.3
      ? 'min'
      : maxEndArea > minEndArea * 1.3
        ? 'max'
        : null;
    assert.ok(hiltEnd, `${weapon.displayName} has distinct hilt and blade-tip ends.`);
    assert.ok(weapon.attachment.gripEnd.startsWith(hiltEnd),
      `${weapon.displayName} mounts its ${hiltEnd}-end hilt in the hand.`);
  }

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
    EQUIPPABLE_WEAPONS['Buster Sword'],
    twoHandedWeapons.find((weapon) => weapon.id === 'corrupted-greatsword'),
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
      const gripDirection = label === 'Dwarf' && weapon.category === 'axe'
        ? orientDwarfAxeTipUp(rig.model, weaponHand, placement.direction)
        : placement.direction;
      mount.root.quaternion.setFromUnitVectors(mount.gripToTip, gripDirection);
      mount.root.position.copy(placement.position);
      attachWeaponMount(mount, weaponHand);
      const gripTarget = createOffHandGripTarget(
        mount,
        weapon.attachment.gripOffset,
        label === 'Dwarf' && weapon.category === 'axe' ? 0.16 : 0.22,
        label === 'Dwarf' && weapon.category === 'axe',
      );
      const gripTargetDirection = gripTarget.position.clone().normalize()
        .dot(mount.gripToTip.clone().normalize());
      assert.ok(label === 'Dwarf' && weapon.category === 'axe'
        ? gripTargetDirection > 0.999
        : gripTargetDirection < -0.999,
      `${weapon.displayName} off-hand target follows the configured handle direction.`);
      rig.setTwoHandGripTarget(null);
      for (let frame = 0; frame < 60; frame++) {
        rig.update(1 / 60, 0, false, false, false, false, false, false);
      }
      const weaponForearm = weaponHand.parent;
      const weaponUpperArm = weaponForearm.parent;
      const baselineRightUpper = weaponUpperArm.quaternion.clone();
      const baselineRightForearm = weaponForearm.quaternion.clone();
      rig.setTwoHandGripTarget(
        gripTarget,
        label === 'Dwarf' && weapon.category === 'axe' ? -0.17 : undefined,
      );

      const correctDwarfAxeOrientation = (minimumUpDot) => {
        if (label !== 'Dwarf' || weapon.category !== 'axe') return;
        const currentDirection = mount.gripToTip.clone()
          .applyQuaternion(mount.root.quaternion);
        const direction = orientDwarfAxeTipUp(
          rig.model,
          weaponHand,
          currentDirection,
          minimumUpDot,
        );
        mount.root.quaternion.setFromUnitVectors(mount.gripToTip, direction);
        rig.refreshTwoHandGrip();
      };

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
      correctDwarfAxeOrientation(0.35);
      assertGripAligned(`${label} idle`);
      const weaponArmPoseChange = baselineRightUpper.angleTo(weaponUpperArm.quaternion);
      const maximumWeaponArmPoseChange = label === 'Dwarf' && weapon.category === 'axe' ? 1.52 : 1.2;
      assert.ok(weaponArmPoseChange < maximumWeaponArmPoseChange,
        `${label} keeps the weapon arm in a natural range ` +
        `(pose change ${weaponArmPoseChange.toFixed(3)} radians).`);
      assert.ok(baselineRightForearm.angleTo(weaponForearm.quaternion) < 0.15,
        `${label} preserves the weapon forearm pose.`);
      if (label === 'Dwarf') {
        const dwarfGripHeight = gripTarget.getWorldPosition(new THREE.Vector3()).y;
        const shoulderHeight = upperArm.getWorldPosition(new THREE.Vector3()).y;
        assert.ok(dwarfGripHeight < shoulderHeight,
          'Dwarf off-hand grip remains below shoulder height.');
        if (weapon.category === 'axe') {
          assert.ok(dwarfGripHeight > shoulderHeight - 0.35,
            'Dwarf axe grip stays raised around chest height.');
        }
      }
      if (weapon.displayName === 'Buster Sword') {
        const characterForward = new THREE.Vector3(0, 0, 1)
          .applyQuaternion(rig.model.getWorldQuaternion(new THREE.Quaternion()));
        const bladeDirection = mount.gripToTip.clone()
          .applyQuaternion(mount.root.getWorldQuaternion(new THREE.Quaternion()));
        assert.ok(bladeDirection.dot(characterForward) > 0,
          `${label} Buster Sword blade points forward.`);
      }
      if (label === 'Dwarf' && weapon.category === 'axe') {
        const bladeDirection = mount.gripToTip.clone()
          .applyQuaternion(mount.root.getWorldQuaternion(new THREE.Quaternion()));
        const dwarfUp = new THREE.Vector3(0, 1, 0)
          .applyQuaternion(rig.model.getWorldQuaternion(new THREE.Quaternion()));
        const bladeUpDot = bladeDirection.dot(dwarfUp);
        assert.ok(bladeUpDot > 0.3,
          `Dwarf two-handed axes keep the blade head above the hands (dot ${bladeUpDot.toFixed(3)}).`);
      }
      rig.update(1 / 30, 1, false, false, false, false, false, false);
      correctDwarfAxeOrientation(0.35);
      assertGripAligned(`${label} walking`);
      rig.update(1 / 30, 1, true, false, false, false, false, false);
      correctDwarfAxeOrientation(0.35);
      assertGripAligned(`${label} sprinting`);
      const axeSwingHeights = [];
      for (let sequence = 0; sequence < 3; sequence++) {
        const attackFrames = label === 'Dwarf' && weapon.category === 'axe' ? 30 : 12;
        for (let frame = 0; frame < attackFrames; frame++) {
          rig.update(1 / 30, sequence === 0 ? 0 : 1, false, true, false, false, false, false, sequence);
          correctDwarfAxeOrientation(-0.15);
          assertGripAligned(`${label} attack ${sequence}, frame ${frame}`);
          if (label === 'Dwarf' && weapon.category === 'axe') {
            axeSwingHeights.push(weaponGltf.scene.localToWorld(mount.bladeTip.clone()).y);
          }
        }
      }
      if (label === 'Dwarf' && weapon.category === 'axe') {
        const lowestAxeTip = Math.min(...axeSwingHeights);
        const highestAxeTip = Math.max(...axeSwingHeights);
        assert.ok(lowestAxeTip > 0.5,
          `Dwarf axe stays clear of the ground through its swings (lowest tip ${lowestAxeTip.toFixed(2)} m).`);
        assert.ok(highestAxeTip - lowestAxeTip > 0.5,
          'Dwarf axe swings travel through a visible, controlled arc.');

        const heavyAxeSwingHeights = [];
        for (let sequence = 0; sequence < 3; sequence++) {
          for (let frame = 0; frame < 30; frame++) {
            rig.update(
              1 / 30,
              0,
              false,
              true,
              false,
              false,
              false,
              false,
              sequence,
              false,
              false,
              true,
            );
            correctDwarfAxeOrientation(-0.15);
            assertGripAligned(`Dwarf heavy axe attack ${sequence}, frame ${frame}`);
            heavyAxeSwingHeights.push(weaponGltf.scene.localToWorld(mount.bladeTip.clone()).y);
          }
        }
        assert.ok(Math.min(...heavyAxeSwingHeights) > 0.5,
          'Dwarf heavy axe swings stay clear of the ground.');
        assert.ok(Math.max(...heavyAxeSwingHeights) - Math.min(...heavyAxeSwingHeights) > 0.5,
          'Dwarf heavy axe swings travel through a visible, controlled arc.');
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
