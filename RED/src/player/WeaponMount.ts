import * as THREE from 'three';
import type { WeaponAttachmentConfig } from './WeaponConfig';

export interface WeaponMount {
  root: THREE.Group;
  gripToTip: THREE.Vector3;
  headDirection: THREE.Vector3 | null;
  bladeHilt: THREE.Vector3;
  bladeTip: THREE.Vector3;
  worldScale: number;
}

export function getWeaponGripPlacement(
  rig: THREE.Object3D,
  socket: THREE.Object3D,
  attachment: WeaponAttachmentConfig,
): { direction: THREE.Vector3; position: THREE.Vector3 } {
  const isElfWeaponSocket = attachment.socketName === 'ElfWeaponSocket';
  if (attachment.socketName !== 'hand_R' && !isElfWeaponSocket) {
    return {
      direction: new THREE.Vector3(0, -1, 0),
      position: new THREE.Vector3(),
    };
  }
  const handBone = socket instanceof THREE.Bone
    ? socket
    : isElfWeaponSocket && socket.parent instanceof THREE.Bone
      ? socket.parent
      : null;
  if (!handBone
    || (isElfWeaponSocket && handBone.name !== 'hand_R')
    || (attachment.socketName === 'hand_R'
      && handBone.name !== 'hand_R'
      && handBone.name !== 'RightHand')) {
    throw new Error(`Weapon attachment requires an animated hand bone; received "${socket.name}".`);
  }

  rig.updateWorldMatrix(true, true);
  socket.updateWorldMatrix(true, false);
  handBone.updateWorldMatrix(true, false);
  const parent = handBone.parent;
  if (!parent) throw new Error(`The weapon hand "${handBone.name}" has no parent bone.`);

  const parentPosition = parent.getWorldPosition(new THREE.Vector3());
  const handPosition = handBone.getWorldPosition(new THREE.Vector3());
  const worldDirection = handPosition.sub(parentPosition);
  if (worldDirection.lengthSq() < 1e-8) {
    throw new Error(`The weapon hand "${handBone.name}" has no measurable direction from its parent.`);
  }
  const direction = worldDirection
    .applyQuaternion(socket.getWorldQuaternion(new THREE.Quaternion()).invert())
    .normalize();

  const socketInverse = socket.matrixWorld.clone().invert();
  const gripCenter = new THREE.Vector3();
  let totalWeight = 0;
  rig.traverse((object) => {
    if (!(object instanceof THREE.SkinnedMesh)) return;
    const joint = object.skeleton.bones.indexOf(handBone);
    if (joint < 0) return;
    const positions = object.geometry.getAttribute('position');
    const skinIndices = object.geometry.getAttribute('skinIndex');
    const skinWeights = object.geometry.getAttribute('skinWeight');
    if (!skinIndices || !skinWeights) return;
    object.updateMatrixWorld(true);
    object.skeleton.update();
    const point = new THREE.Vector3();
    for (let vertex = 0; vertex < positions.count; vertex++) {
      let weight = 0;
      for (let influence = 0; influence < 4; influence++) {
        if (skinIndices.getComponent(vertex, influence) === joint) {
          weight += skinWeights.getComponent(vertex, influence);
        }
      }
      if (weight <= 0) continue;
      point.fromBufferAttribute(positions, vertex);
      object.applyBoneTransform(vertex, point);
      object.localToWorld(point);
      point.applyMatrix4(socketInverse);
      gripCenter.addScaledVector(point, weight);
      totalWeight += weight;
    }
  });
  if (totalWeight === 0) {
    throw new Error(`Could not resolve the palm center: no skinned vertices use "${handBone.name}".`);
  }

  return {
    direction,
    position: gripCenter.multiplyScalar(1 / totalWeight),
  };
}

export function getAxeMountOrientation(
  rig: THREE.Object3D,
  socket: THREE.Object3D,
  shaftDirection: THREE.Vector3,
  headDirection: THREE.Vector3,
): THREE.Quaternion {
  const rigRotation = rig.getWorldQuaternion(new THREE.Quaternion());
  const socketInverse = socket.getWorldQuaternion(new THREE.Quaternion()).invert();
  const targetShaft = new THREE.Vector3(0.45, 0.82, 0.35).normalize()
    .applyQuaternion(rigRotation)
    .applyQuaternion(socketInverse);
  const targetHead = new THREE.Vector3(0, 0, 1)
    .applyQuaternion(rigRotation)
    .applyQuaternion(socketInverse);

  const makeFrame = (shaft: THREE.Vector3, head: THREE.Vector3): THREE.Matrix4 => {
    const y = shaft.clone().normalize();
    const x = head.clone().addScaledVector(y, -head.dot(y));
    if (x.lengthSq() <= 1e-8) {
      throw new Error('The axe head direction must be perpendicular to its shaft.');
    }
    x.normalize();
    const z = new THREE.Vector3().crossVectors(x, y).normalize();
    x.crossVectors(y, z).normalize();
    return new THREE.Matrix4().makeBasis(x, y, z);
  };
  const sourceFrame = makeFrame(shaftDirection, headDirection);
  const targetFrame = makeFrame(targetShaft, targetHead);
  const sourceRotation = new THREE.Quaternion().setFromRotationMatrix(sourceFrame);
  const targetRotation = new THREE.Quaternion().setFromRotationMatrix(targetFrame);
  return targetRotation.multiply(sourceRotation.invert());
}

export function filterWeaponVariant(scene: THREE.Object3D, meshNamePrefix?: string): number {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  if (!meshNamePrefix) return meshes.length;

  const selected = meshes.filter((mesh) => mesh.name.startsWith(`${meshNamePrefix}_`));
  const selectedSet = new Set(selected);
  for (const mesh of meshes) {
    if (!selectedSet.has(mesh)) mesh.removeFromParent();
  }
  return selected.length;
}

export function createWeaponMount(
  scene: THREE.Object3D,
  attachment: WeaponAttachmentConfig,
  scaleMultiplier = 1,
): WeaponMount {
  scene.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(scene);
  const center = bounds.getCenter(new THREE.Vector3());
  const sourceAxis = attachment.lengthDirection
    ? new THREE.Vector3(...attachment.lengthDirection)
    : new THREE.Vector3(
      Number(attachment.lengthAxis === 'x'),
      Number(attachment.lengthAxis === 'y'),
      Number(attachment.lengthAxis === 'z'),
    );
  if (!Number.isFinite(sourceAxis.lengthSq()) || sourceAxis.lengthSq() === 0) {
    throw new Error('Weapon has an invalid length direction.');
  }
  sourceAxis.normalize();
  const axis = sourceAxis.clone().transformDirection(scene.matrixWorld);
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
  const length = maximum - minimum;
  if (!Number.isFinite(length) || length <= 0) {
    throw new Error('Weapon has invalid length-axis geometry.');
  }

  const gripAtMaximum = attachment.gripEnd.startsWith('max');
  const gripProjection = gripAtMaximum ? maximum : minimum;
  const tipProjection = gripAtMaximum ? minimum : maximum;
  if (!Number.isFinite(attachment.gripOffset)
    || attachment.gripOffset < 0
    || attachment.gripOffset >= length) {
    throw new Error(`Weapon has invalid grip offset ${attachment.gripOffset}.`);
  }
  const centerlineOrigin = center.clone().addScaledVector(axis, -center.dot(axis));
  const mountProjection = gripProjection + (gripAtMaximum ? -1 : 1) * attachment.gripOffset;
  const mountPoint = centerlineOrigin.clone().addScaledVector(axis, mountProjection);
  const hiltPoint = centerlineOrigin.clone().addScaledVector(axis, gripProjection);
  const tipPoint = centerlineOrigin.clone().addScaledVector(axis, tipProjection);
  const bladeHilt = scene.worldToLocal(hiltPoint);
  const bladeTip = scene.worldToLocal(tipPoint);
  const parentWorldMatrix = scene.parent?.matrixWorld ?? new THREE.Matrix4();
  const parentWorldInverse = parentWorldMatrix.clone().invert();
  const mountPointInParent = mountPoint.clone().applyMatrix4(parentWorldInverse);
  const gripToTip = axis.clone().transformDirection(parentWorldInverse);
  const headDirection = attachment.headDirection
    ? new THREE.Vector3(...attachment.headDirection)
      .transformDirection(scene.matrixWorld)
      .transformDirection(parentWorldInverse)
    : null;
  const assetOffset = new THREE.Group();
  assetOffset.position.copy(mountPointInParent).negate();
  assetOffset.add(scene);

  gripToTip.multiplyScalar(gripAtMaximum ? -1 : 1);
  const handDown = new THREE.Vector3(0, -1, 0);
  const root = new THREE.Group();
  root.quaternion.setFromUnitVectors(gripToTip, handDown);
  const worldScale = (attachment.targetHeight * scaleMultiplier) / length;
  root.scale.setScalar(worldScale);
  root.add(assetOffset);
  return { root, gripToTip, headDirection, bladeHilt, bladeTip, worldScale };
}

export function attachWeaponMount(mount: WeaponMount, socket: THREE.Object3D): void {
  socket.updateWorldMatrix(true, false);
  const inheritedScale = socket.getWorldScale(new THREE.Vector3());
  if (![inheritedScale.x, inheritedScale.y, inheritedScale.z].every(
    (scale) => Number.isFinite(scale) && Math.abs(scale) > 1e-8,
  )) {
    throw new Error(`Weapon socket "${socket.name}" has an invalid world scale.`);
  }

  mount.root.scale.set(
    mount.worldScale / Math.abs(inheritedScale.x),
    mount.worldScale / Math.abs(inheritedScale.y),
    mount.worldScale / Math.abs(inheritedScale.z),
  );
  socket.add(mount.root);
}

export function createOffHandGripTarget(
  mount: WeaponMount,
  gripOffset: number,
  maximumDistance = 0.22,
  towardTip = false,
): THREE.Object3D {
  const gripTarget = new THREE.Object3D();
  gripTarget.name = 'OffHandGrip';
  gripTarget.position.copy(mount.gripToTip)
    .normalize()
    .multiplyScalar((towardTip ? 1 : -1)
      * Math.min(gripOffset * 0.8, maximumDistance)
      / mount.worldScale);
  mount.root.add(gripTarget);
  return gripTarget;
}
