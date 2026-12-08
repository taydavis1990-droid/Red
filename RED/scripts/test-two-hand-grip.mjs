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

const getAxeHeadPosition = (scene, meshNamePrefix, rig) => {
  const head = [
    `${meshNamePrefix}_BladeEdge`,
    `${meshNamePrefix}_BladeL`,
    `${meshNamePrefix}_BladeArmour`,
    `${meshNamePrefix}_BladeTier`,
    `${meshNamePrefix}_BladeR`,
  ].map((name) => scene.getObjectByName(name)).find(Boolean);
  assert.ok(head instanceof THREE.Mesh, `${meshNamePrefix} has a detectable axe head.`);
  scene.updateWorldMatrix(true, true);
  const headWorldPosition = new THREE.Box3()
    .setFromObject(head)
    .getCenter(new THREE.Vector3());
  return headWorldPosition.applyMatrix4(rig.matrixWorld.clone().invert());
};

const getMaximumPointDistance = (points) => {
  let maximum = 0;
  for (let first = 0; first < points.length; first++) {
    for (let second = first + 1; second < points.length; second++) {
      maximum = Math.max(maximum, points[first].distanceTo(points[second]));
    }
  }
  return maximum;
};

const getAxisSpan = (points, axis) => {
  const values = points.map((point) => point[axis]);
  return Math.max(...values) - Math.min(...values);
};

const getAverageAxisPosition = (points, axis) =>
  points.reduce((total, point) => total + point[axis], 0) / points.length;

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
      getAxeMountOrientation,
      getWeaponGripPlacement,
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
    ...twoHandedWeapons.filter((weapon) => weapon.category === 'axe'),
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
      if (label === 'Dwarf' && weapon.category === 'axe') {
        assert.ok(mount.headDirection, `${weapon.displayName} defines its head direction.`);
        mount.root.quaternion.copy(getAxeMountOrientation(
          rig.model,
          weaponHand,
          mount.gripToTip,
          mount.headDirection,
        ));
      } else {
        mount.root.quaternion.setFromUnitVectors(mount.gripToTip, placement.direction);
      }
      mount.root.position.copy(placement.position);
      attachWeaponMount(mount, weaponHand);
      const gripTarget = createOffHandGripTarget(
        mount,
        weapon.attachment.gripOffset,
        label === 'Dwarf' && weapon.category === 'axe' ? 0.2 : 0.22,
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
      if (label === 'Dwarf' && weapon.category === 'axe') {
        mount.root.quaternion.copy(getAxeMountOrientation(
          rig.model,
          weaponHand,
          mount.gripToTip,
          mount.headDirection,
        ));
        rig.refreshTwoHandGrip();
      }
      assertGripAligned(`${label} idle`);
      const weaponArmPoseChange = baselineRightUpper.angleTo(weaponUpperArm.quaternion);
      const maximumWeaponArmPoseChange = label === 'Dwarf' && weapon.category === 'axe' ? 1.7 : 1.2;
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
          assert.ok(dwarfGripHeight > shoulderHeight - 0.4,
            `Dwarf axe grip stays raised around chest height ` +
            `(grip ${dwarfGripHeight.toFixed(2)} m, shoulder ${shoulderHeight.toFixed(2)} m).`);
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
        const headFromHand = getAxeHeadPosition(
          weaponGltf.scene,
          weapon.meshNamePrefix,
          rig.model,
        ).sub(weaponHand.getWorldPosition(new THREE.Vector3())
          .applyMatrix4(rig.model.matrixWorld.clone().invert()));
        const inverseRigRotation = rig.model.getWorldQuaternion(new THREE.Quaternion()).invert();
        const shaftInRig = mount.gripToTip.clone()
          .applyQuaternion(mount.root.getWorldQuaternion(new THREE.Quaternion()))
          .applyQuaternion(inverseRigRotation)
          .normalize();
        const headSideInRig = headFromHand.clone()
          .addScaledVector(shaftInRig, -headFromHand.dot(shaftInRig))
          .normalize();
        assert.ok(headFromHand.y > -0.05,
          `${weapon.displayName} keeps its head above the Dwarf's hands ` +
          `(offset ${headFromHand.toArray().map((value) => value.toFixed(3)).join(', ')} m).`);
        assert.ok(headSideInRig.z > 0,
          `${weapon.displayName} does not turn its blade head behind the Dwarf ` +
          `(side ${headSideInRig.toArray().map((value) => value.toFixed(3)).join(', ')}).`);
      }
      rig.update(1 / 30, 1, false, false, false, false, false, false);
      if (label === 'Dwarf' && weapon.category === 'axe') {
        mount.root.quaternion.copy(getAxeMountOrientation(
          rig.model,
          weaponHand,
          mount.gripToTip,
          mount.headDirection,
        ));
        rig.refreshTwoHandGrip();
      }
      assertGripAligned(`${label} walking`);
      rig.update(1 / 30, 1, true, false, false, false, false, false);
      if (label === 'Dwarf' && weapon.category === 'axe') {
        mount.root.quaternion.copy(getAxeMountOrientation(
          rig.model,
          weaponHand,
          mount.gripToTip,
          mount.headDirection,
        ));
        rig.refreshTwoHandGrip();
      }
      assertGripAligned(`${label} sprinting`);
      const axeSwingPositions = [];
      const lightAxeSwingPaths = [];
      for (let sequence = 0; sequence < 3; sequence++) {
        const attackFrames = label === 'Dwarf' && weapon.category === 'axe' ? 30 : 12;
        const sequencePositions = [];
        for (let frame = 0; frame < attackFrames; frame++) {
          const movement = label === 'Dwarf' && weapon.category === 'axe'
            ? 0
            : sequence === 0 ? 0 : 1;
          rig.update(1 / 30, movement, false, true, false, false, false, false, sequence);
          assertGripAligned(`${label} attack ${sequence}, frame ${frame}`);
          if (label === 'Dwarf' && weapon.category === 'axe') {
            const position = getAxeHeadPosition(
              weaponGltf.scene,
              weapon.meshNamePrefix,
              rig.model,
            );
            axeSwingPositions.push(position);
            sequencePositions.push(position);
          }
        }
        if (label === 'Dwarf' && weapon.category === 'axe') {
          lightAxeSwingPaths.push(sequencePositions);
          for (let frame = 0; frame < 10; frame++) {
            rig.update(1 / 30, 0, false, false, false, false, false, false);
            mount.root.quaternion.copy(getAxeMountOrientation(
              rig.model,
              weaponHand,
              mount.gripToTip,
              mount.headDirection,
            ));
            rig.refreshTwoHandGrip();
            assertGripAligned(`Dwarf idle recovery after light axe attack ${sequence}, frame ${frame}`);
          }
        }
      }
      if (label === 'Dwarf' && weapon.category === 'axe') {
        const lowestLightHead = Math.min(...axeSwingPositions.map((position) => position.y));
        assert.ok(lowestLightHead > 0.05,
          `${weapon.displayName} keeps its blade head clear of the ground on light attacks ` +
          `(lowest ${lowestLightHead.toFixed(2)} m).`);
        assert.ok(getMaximumPointDistance(axeSwingPositions) > 0.8,
          `${weapon.displayName} moves its blade head through a big light-attack arc.`);
        for (const [sequence, positions] of lightAxeSwingPaths.entries()) {
          const timing = GRAB3D_DWARF.attackTimings.light[sequence];
          const hitPositions = positions.filter((_, frame) => {
            const elapsed = (frame + 1) / 30;
            return elapsed >= timing.hitStart && elapsed <= timing.hitEnd;
          });
          const windupPositions = positions.slice(1, 5);
          const hitForwardPosition = getAverageAxisPosition(hitPositions, 'z');
          const windupForwardPosition = getAverageAxisPosition(windupPositions, 'z');
          const sidewaysSpan = getAxisSpan(positions, 'x');
          assert.ok(sidewaysSpan > 0.4,
            `${weapon.displayName} light attack ${sequence} sweeps sideways ` +
            `(span ${sidewaysSpan.toFixed(2)} m).`);
          assert.ok(hitForwardPosition > 0
            && hitForwardPosition > windupForwardPosition + 0.2,
          `${weapon.displayName} light attack ${sequence} drives its hit toward enemies in front ` +
            `(windup z ${windupForwardPosition.toFixed(2)} m, hit z ${hitForwardPosition.toFixed(2)} m).`);
        }

        const heavyAxeSwingPositions = [];
        const heavyAxeSwingPaths = [];
        const headEnd = rig.model.getObjectByName('head_end');
        assert.ok(headEnd instanceof THREE.Bone, 'Dwarf rig exposes its head-end reference bone.');
        rig.model.updateWorldMatrix(true, true);
        const headTopHeight = rig.model.worldToLocal(
          headEnd.getWorldPosition(new THREE.Vector3()),
        ).y;
        for (let sequence = 0; sequence < 3; sequence++) {
          const sequencePositions = [];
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
            assertGripAligned(`Dwarf heavy axe attack ${sequence}, frame ${frame}`);
            const position = getAxeHeadPosition(
              weaponGltf.scene,
              weapon.meshNamePrefix,
              rig.model,
            );
            heavyAxeSwingPositions.push(position);
            sequencePositions.push(position);
          }
          heavyAxeSwingPaths.push(sequencePositions);
          for (let frame = 0; frame < 10; frame++) {
            rig.update(1 / 30, 0, false, false, false, false, false, false);
            mount.root.quaternion.copy(getAxeMountOrientation(
              rig.model,
              weaponHand,
              mount.gripToTip,
              mount.headDirection,
            ));
            rig.refreshTwoHandGrip();
            assertGripAligned(`Dwarf idle recovery after heavy axe attack ${sequence}, frame ${frame}`);
          }
        }
        const lowestHeavyHead = Math.min(...heavyAxeSwingPositions.map((position) => position.y));
        assert.ok(lowestHeavyHead > -0.02,
          `${weapon.displayName} avoids clipping its blade head through the ground on heavy attacks ` +
          `(lowest ${lowestHeavyHead.toFixed(2)} m).`);
        assert.ok(getMaximumPointDistance(heavyAxeSwingPositions) > 0.9,
          `${weapon.displayName} moves its blade head through a big heavy-attack arc.`);
        for (const [sequence, positions] of heavyAxeSwingPaths.entries()) {
          const timing = GRAB3D_DWARF.attackTimings.heavy[sequence];
          const hitPositions = positions.filter((_, frame) => {
            const elapsed = (frame + 1) / 30;
            return elapsed >= timing.hitStart && elapsed <= timing.hitEnd;
          });
          const windupPositions = positions.filter((_, frame) => {
            const elapsed = (frame + 1) / 30;
            return elapsed >= 0.12 && elapsed <= 0.32;
          });
          const hitForwardPosition = getAverageAxisPosition(hitPositions, 'z');
          const windupForwardPosition = getAverageAxisPosition(windupPositions, 'z');
          const sidewaysSpan = getAxisSpan(positions, 'x');
          const windupHeadHeight = Math.max(...windupPositions.map((position) => position.y));
          assert.ok(sidewaysSpan > 0.6,
            `${weapon.displayName} heavy attack ${sequence} sweeps sideways ` +
            `(span ${sidewaysSpan.toFixed(2)} m).`);
          assert.ok(hitForwardPosition > 0
            && hitForwardPosition > windupForwardPosition + 0.2,
          `${weapon.displayName} heavy attack ${sequence} drives its hit toward enemies in front ` +
            `(windup z ${windupForwardPosition.toFixed(2)} m, hit z ${hitForwardPosition.toFixed(2)} m).`);
          assert.ok(windupHeadHeight > headTopHeight + 0.05,
            `${weapon.displayName} heavy attack ${sequence} lifts its axe head overhead ` +
            `(axe ${windupHeadHeight.toFixed(2)} m, head ${headTopHeight.toFixed(2)} m).`);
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
