import * as THREE from 'three';
import type { AssetManager, LoadedModel } from '../core/AssetManager';
import type { CharacterRig } from './CharacterRig';
import type { DodgeAnimationState, DodgeDirection } from '../player/DodgeConfig';

export type ActorAnimationState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'attack'
  | 'heavyAttack'
  | 'hit'
  | 'death'
  | 'block'
  | 'jump'
  | DodgeAnimationState;

export type ActorAnimationMap = Partial<Record<ActorAnimationState, string | readonly string[]>>;

export interface AttackAnimationTiming {
  duration: number;
  hitStart: number;
  hitEnd: number;
  damageMultiplier: number;
}

export interface RiggedActorReview {
  name: string;
  author: string;
  sourceUrl: string;
  license: string;
  fileSizeBytes: number;
  faceCount: number;
  maxTextureSize: number;
  externalResourceCount: number;
  skeletonBoneCount: number;
  animationClips: readonly string[];
  branded?: boolean;
  placeholder?: boolean;
}

export interface RiggedCharacterAssetConfig {
  path: string;
  targetHeight: number;
  proceduralFallback?: boolean;
  walkSpeed?: number;
  runSpeed?: number;
  walkWhenMoving?: boolean;
  animationLibraryPath?: string;
  fallbackAnimations?: ActorAnimationMap;
  attackTimings?: Partial<Record<'light' | 'heavy', readonly AttackAnimationTiming[]>>;
  hitReactionDuration?: number;
  attackBoneNames?: readonly string[];
  twoHandGripBoneNames?: readonly [string, string, string];
  groundOffset?: number;
  rotationY?: number;
  animations: ActorAnimationMap;
  rootBoneName?: string;
  inPlaceRootMotionClips?: readonly string[];
  weaponSocketName?: string;
  review: RiggedActorReview;
}

const ALLOWED_LICENSES = new Set([
  'CC0-1.0',
  'CC-BY-4.0',
  'CC-BY-SA-4.0',
  'MIT',
  'Apache-2.0',
]);

export function validateRiggedActorReview(review: RiggedActorReview): string[] {
  const failures: string[] = [];
  if (!review.name.trim() || /test|mannequin|placeholder|sample|cesium|primitive/i.test(review.name)) {
    failures.push('The asset name indicates a test, sample, mannequin, or placeholder model.');
  }
  if (!review.author.trim() || !review.sourceUrl.startsWith('https://')) {
    failures.push('The credited author and original HTTPS source are required.');
  }
  if (!ALLOWED_LICENSES.has(review.license)) failures.push(`Unapproved or unverified license: ${review.license || 'missing'}.`);
  if (review.branded) failures.push('Branded sample content is not accepted.');
  if (review.placeholder) failures.push('Placeholder geometry is not accepted.');
  if (review.fileSizeBytes <= 0 || review.fileSizeBytes > 20 * 1024 * 1024) {
    failures.push('The model must be non-empty and no larger than 20 MiB.');
  }
  if (review.faceCount <= 0 || review.faceCount > 80_000) failures.push('The model must contain 1-80,000 faces.');
  if (review.maxTextureSize <= 0 || review.maxTextureSize > 4096) {
    failures.push('Textures must be no larger than 4096 pixels per side.');
  }
  if (review.externalResourceCount < 0 || review.externalResourceCount > 8) {
    failures.push('The model may reference no more than eight external resources.');
  }
  if (review.skeletonBoneCount < 12) failures.push('A usable character skeleton must contain at least 12 bones.');
  if (new Set(review.animationClips).size !== review.animationClips.length) {
    failures.push('The reviewed animation clip list contains duplicate names.');
  }
  return failures;
}

export class GLTFCharacterRig implements CharacterRig {
  readonly model = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly animationByName: Map<string, THREE.AnimationClip>;
  private readonly bones = new Map<string, THREE.Bone>();
  private readonly attackActions = new Map<'attack' | 'heavyAttack' | 'block', THREE.AnimationAction[]>();
  private readonly reactionPivot = new THREE.Group();
  private activeAction: THREE.AnimationAction | null = null;
  private activeAttackAction: THREE.AnimationAction | null = null;
  private activeOverlayState: 'attack' | 'heavyAttack' | 'block' | null = null;
  private activeTransient: ActorAnimationState | null = null;
  private locomotionState: ActorAnimationState = 'idle';
  private previousSprinting = false;
  private sprintTransitionRemaining = 0;
  private hitClipTimeScale = 1;
  private attackPlaybackSpeed = 1;
  private recoilPitch = 0;
  private recoilRoll = 0;
  private twoHandGripTarget: THREE.Object3D | null = null;
  private twoHandWeaponWristHeightOffset: number | undefined;
  private previousTwoHandGripPose: {
    upperArm: THREE.Quaternion;
    forearm: THREE.Quaternion;
    weaponUpperArm: THREE.Quaternion;
  } | null = null;
  private disposed = false;

  constructor(
    private readonly loaded: LoadedModel,
    private readonly config: RiggedCharacterAssetConfig,
    private readonly assets: AssetManager,
    additionalClips: readonly THREE.AnimationClip[] = [],
  ) {
    const validationFailures = validateRiggedActorReview(config.review);
    if (validationFailures.length) throw new Error(validationFailures.join(' '));

    const bones = new Set<THREE.Bone>();
    const geometries = new Set<THREE.BufferGeometry>();
    let faceCount = 0;
    let maxTextureSize = 0;
    let hasSkinnedMesh = false;
    loaded.scene.traverse((object) => {
      if (object instanceof THREE.Bone) this.bones.set(object.name, object);
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = true;
      object.receiveShadow = true;
      if (object instanceof THREE.SkinnedMesh) {
        hasSkinnedMesh = true;
        object.skeleton.bones.forEach((bone) => bones.add(bone));
      }
      if (!geometries.has(object.geometry)) {
        geometries.add(object.geometry);
        faceCount += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3;
      }
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        for (const value of Object.values(material)) {
          if (!(value instanceof THREE.Texture)) continue;
          const image = value.image as { width?: number; height?: number } | undefined;
          maxTextureSize = Math.max(maxTextureSize, image?.width ?? 0, image?.height ?? 0);
        }
      }
    });
    if (!hasSkinnedMesh || bones.size < 12) {
      throw new Error('The configured character model does not contain a usable skinned skeleton.');
    }
    const missingGripBones = (config.twoHandGripBoneNames ?? [])
      .filter((name) => !this.bones.has(name));
    if (missingGripBones.length) {
      throw new Error(`Configured two-hand grip bones are missing from the GLB: ${missingGripBones.join(', ')}.`);
    }
    if (bones.size !== config.review.skeletonBoneCount) {
      throw new Error(`Reviewed ${config.review.skeletonBoneCount} skeleton bones but loaded ${bones.size}.`);
    }
    if (faceCount > 80_000 || Math.abs(faceCount - config.review.faceCount) > Math.max(12, faceCount * 0.1)) {
      throw new Error(`The loaded model face count (${faceCount}) does not match the reviewed budget.`);
    }
    if (maxTextureSize > 4096 || maxTextureSize > config.review.maxTextureSize) {
      throw new Error(`The loaded texture size (${maxTextureSize}px) exceeds the reviewed budget.`);
    }

    loaded.scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(loaded.scene);
    const sourceHeight = bounds.max.y - bounds.min.y;
    if (!Number.isFinite(sourceHeight) || sourceHeight <= 0 || !Number.isFinite(config.targetHeight) || config.targetHeight <= 0) {
      throw new Error('The configured character model has invalid bounds or target height.');
    }

    this.model.rotation.y = config.rotationY ?? 0;
    const scale = config.targetHeight / sourceHeight;
    this.model.scale.setScalar(scale);
    loaded.scene.position.y = (config.groundOffset ?? 0) / scale - bounds.min.y;
    this.model.add(this.reactionPivot);
    this.reactionPivot.add(loaded.scene);
    this.mixer = new THREE.AnimationMixer(loaded.scene);
    const inPlaceRootMotionClips = new Set(config.inPlaceRootMotionClips ?? []);
    const rootBoneNames = new Set([...bones].map((bone) => bone.name));
    if (inPlaceRootMotionClips.size
      && (!config.rootBoneName || !rootBoneNames.has(config.rootBoneName))) {
      throw new Error(`The in-place root bone "${config.rootBoneName ?? ''}" is missing from the imported skeleton.`);
    }
    const actualClipNames = loaded.animations.map((clip) => clip.name).sort();
    const reviewedClipNames = [...config.review.animationClips].sort();
    if (actualClipNames.length !== reviewedClipNames.length
      || actualClipNames.some((name, index) => name !== reviewedClipNames[index])) {
      throw new Error('The loaded animation clips do not match the reviewed asset inventory.');
    }
    const missingRootMotionClips = [...inPlaceRootMotionClips]
      .filter((name) => !actualClipNames.includes(name));
    if (missingRootMotionClips.length) {
      throw new Error(`Root-motion correction references missing clips: ${missingRootMotionClips.join(', ')}.`);
    }
    this.animationByName = new Map<string, THREE.AnimationClip>();
    for (const clip of [...loaded.animations, ...additionalClips]) {
      if (this.animationByName.has(clip.name)) {
        throw new Error(`Duplicate character animation clip name "${clip.name}".`);
      }
      let preparedClip = clip;
      if (config.rootBoneName && inPlaceRootMotionClips.has(clip.name)) {
        const rootTranslationTrack = `${config.rootBoneName}.position`;
        const tracks = clip.tracks.filter((track) => track.name !== rootTranslationTrack);
        if (tracks.length === clip.tracks.length) {
          throw new Error(`The "${clip.name}" root translation track "${rootTranslationTrack}" was not found.`);
        }
        preparedClip = new THREE.AnimationClip(clip.name, clip.duration, tracks, clip.blendMode);
      }
      this.animationByName.set(clip.name, preparedClip);
    }
    const configuredClipNames = Object.values(config.animations)
      .flatMap((mapping) => mapping === undefined ? [] : typeof mapping === 'string' ? [mapping] : [...mapping]);
    const missingClips = configuredClipNames.filter((name) => !this.animationByName.has(name));
    if (missingClips.length) {
      throw new Error(`Configured character animations are missing from the GLB: ${missingClips.join(', ')}.`);
    }
    if (config.attackBoneNames?.length) {
      const missingBones = config.attackBoneNames.filter((name) => !this.bones.has(name));
      if (missingBones.length) {
        throw new Error(`Configured upper-body animation bones are missing from the GLB: ${missingBones.join(', ')}.`);
      }
      const attackBoneNames = new Set(config.attackBoneNames);
      for (const state of ['attack', 'heavyAttack', 'block'] as const) {
        const mapping = config.animations[state];
        const names = mapping === undefined ? [] : typeof mapping === 'string' ? [mapping] : [...mapping];
        const actions = names.map((name) => {
          const sourceClip = this.animationByName.get(name);
          if (!sourceClip) throw new Error(`The "${state}" animation "${name}" is missing.`);
          const tracks = sourceClip.tracks
            .filter((track) => {
              const separator = track.name.indexOf('.');
              return separator !== -1
                && attackBoneNames.has(track.name.slice(0, separator))
                && track.name.endsWith('.quaternion');
            })
            .map((track) => track.clone());
          if (!tracks.length) {
            throw new Error(`The "${sourceClip.name}" clip has no rotation tracks for the configured upper-body bones.`);
          }
          const clip = new THREE.AnimationClip(
            `${sourceClip.name}-UpperBody`,
            sourceClip.duration,
            tracks,
            THREE.AdditiveAnimationBlendMode,
          );
          THREE.AnimationUtils.makeClipAdditive(clip, 0, sourceClip);
          return this.mixer.clipAction(clip);
        });
        if (actions.length) this.attackActions.set(state, actions);
      }
    }
  }

  get supportsWeaponSweep(): boolean {
    return (this.attackActions.get('attack')?.length ?? 0) > 0;
  }

  setTwoHandGripTarget(target: THREE.Object3D | null, wristHeightOffset?: number): void {
    this.twoHandGripTarget = target;
    this.twoHandWeaponWristHeightOffset = target ? wristHeightOffset : undefined;
  }

  refreshTwoHandGrip(): void {
    this.restoreTwoHandGripPose();
    this.applyTwoHandGrip();
  }

  update(
    delta: number,
    movement: number,
    sprinting: boolean,
    attacking: boolean,
    takingDamage: boolean,
    dead: boolean,
    blocking: boolean,
    jumping: boolean,
    attackSequence = 0,
    _casting = false,
    dodging = false,
    heavyAttacking = false,
    dodgeDirection: DodgeDirection | null = null,
  ): void {
    if (this.disposed) return;
    this.restoreTwoHandGripPose();
    if (this.activeTransient === 'death' && !dead) {
      this.activeAction?.fadeOut(0.18);
      this.activeTransient = null;
      this.activeAction = null;
    }
    if (sprinting && !this.previousSprinting) this.sprintTransitionRemaining = 0.2;
    if (!sprinting) this.sprintTransitionRemaining = 0;
    this.previousSprinting = sprinting;
    this.sprintTransitionRemaining = Math.max(0, this.sprintTransitionRemaining - delta);
    this.locomotionState = movement > 0.01
      ? this.config.walkWhenMoving && !sprinting
        ? 'walk'
        : sprinting
          ? this.sprintTransitionRemaining > 0 ? 'run' : 'sprint'
          : 'run'
      : 'idle';

    const dodgeAnimationState: DodgeAnimationState | null = dodgeDirection === 'forward'
      ? 'dodgeForward'
      : dodgeDirection === 'left'
        ? 'dodgeLeft'
        : dodgeDirection === 'right'
          ? 'dodgeRight'
          : null;
    const transient = dead
      ? 'death'
      : takingDamage
        ? 'hit'
        : dodging
          ? dodgeAnimationState
          : jumping && !attacking
            ? 'jump'
            : null;
    if (dodging
      && this.activeTransient
      && this.activeTransient !== 'death'
      && this.activeTransient !== dodgeAnimationState) {
      this.activeAction?.fadeOut(0.08);
      this.activeAction = null;
      this.activeTransient = null;
    }
    const transientStillRunning = this.activeTransient !== null && this.activeAction?.isRunning();
    const override = dead || takingDamage || dodging || jumping && !attacking || transientStillRunning;
    if (transient) {
      this.stopOverlay(0.08);
      this.playTransient(transient, attackSequence);
    }
    else if (this.activeTransient && this.activeTransient !== 'death' && !this.activeAction?.isRunning()) {
      this.activeAction?.fadeOut(0.12);
      this.activeTransient = null;
      this.activeAction = null;
    }

    if (override) {
      this.stopOverlay(0.08);
    } else if (blocking) {
      this.playOverlay('block', 0);
    } else if (attacking) {
      this.playOverlay(heavyAttacking ? 'heavyAttack' : 'attack', attackSequence);
    } else if (this.activeOverlayState === 'block') {
      this.stopOverlay(0.1);
    }
    if (this.activeAttackAction
      && this.activeOverlayState !== 'block'
      && !this.activeAttackAction.isRunning()) this.stopOverlay(0.12);

    if (!this.activeTransient) this.playLoop(this.locomotionState);
    this.mixer.update(delta);
    this.reactionPivot.rotation.x = THREE.MathUtils.damp(this.reactionPivot.rotation.x, this.recoilPitch, 12, delta);
    this.reactionPivot.rotation.z = THREE.MathUtils.damp(this.reactionPivot.rotation.z, this.recoilRoll, 12, delta);
    this.recoilPitch = THREE.MathUtils.damp(this.recoilPitch, 0, 7, delta);
    this.recoilRoll = THREE.MathUtils.damp(this.recoilRoll, 0, 7, delta);
    this.applyTwoHandGrip();
  }

  triggerHitReaction(pitch: number, roll: number, heavy: boolean): void {
    this.recoilPitch = pitch;
    this.recoilRoll = roll;
    this.hitClipTimeScale = heavy ? 1.12 : 1.9;
  }

  setAttackPlaybackSpeed(speed: number): void {
    this.attackPlaybackSpeed = THREE.MathUtils.clamp(speed, 0.5, 1.5);
    if (this.activeAttackAction && this.activeOverlayState !== 'block') {
      this.activeAttackAction.timeScale = this.attackPlaybackSpeed;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.loaded.scene);
    this.assets.releaseModel(this.loaded.scene);
    this.actions.clear();
    this.attackActions.clear();
    this.bones.clear();
    this.model.clear();
  }

  private playOverlay(state: 'attack' | 'heavyAttack' | 'block', sequence: number): void {
    const actions = this.attackActions.get(state);
    const action = actions?.[sequence % (actions.length || 1)];
    if (!action) return;
    if (this.activeAttackAction === action && this.activeOverlayState === state) return;
    const previous = this.activeAttackAction;
    action.reset();
    action.timeScale = this.attackPlaybackSpeed;
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    if (previous && previous !== action) action.crossFadeFrom(previous, 0.08, false).play();
    else action.fadeIn(0.08).play();
    this.activeAttackAction = action;
    this.activeOverlayState = state;
  }

  private restoreTwoHandGripPose(): void {
    const boneNames = this.config.twoHandGripBoneNames;
    const pose = this.previousTwoHandGripPose;
    if (!boneNames || !pose) return;
    this.bones.get(boneNames[0])?.quaternion.copy(pose.upperArm);
    this.bones.get(boneNames[1])?.quaternion.copy(pose.forearm);
    const weaponHand = this.bones.get(this.config.weaponSocketName ?? '');
    weaponHand?.parent?.parent?.quaternion.copy(pose.weaponUpperArm);
    this.previousTwoHandGripPose = null;
  }

  private applyTwoHandGrip(): void {
    const target = this.twoHandGripTarget;
    const boneNames = this.config.twoHandGripBoneNames;
    if (!target || !boneNames || !this.config.weaponSocketName) return;
    const upperArm = this.bones.get(boneNames[0]);
    const forearm = this.bones.get(boneNames[1]);
    const hand = this.bones.get(boneNames[2]);
    const weaponHand = this.bones.get(this.config.weaponSocketName);
    const weaponForearm = weaponHand?.parent;
    const weaponUpperArm = weaponForearm?.parent;
    if (!upperArm || !forearm || !hand || !upperArm.parent || !forearm.parent
      || !(weaponHand instanceof THREE.Bone)
      || !(weaponForearm instanceof THREE.Bone)
      || !(weaponUpperArm instanceof THREE.Bone)) return;

    this.model.updateWorldMatrix(true, true);
    const shoulderPosition = upperArm.getWorldPosition(new THREE.Vector3());
    const elbowPosition = forearm.getWorldPosition(new THREE.Vector3());
    const wristPosition = hand.getWorldPosition(new THREE.Vector3());
    const upperArmLength = shoulderPosition.distanceTo(elbowPosition);
    const forearmLength = elbowPosition.distanceTo(wristPosition);
    if (upperArmLength <= 1e-6 || forearmLength <= 1e-6) return;

    this.previousTwoHandGripPose = {
      upperArm: upperArm.quaternion.clone(),
      forearm: forearm.quaternion.clone(),
      weaponUpperArm: weaponUpperArm.quaternion.clone(),
    };

    const wristHeightOffset = this.twoHandWeaponWristHeightOffset;
    if (wristHeightOffset !== undefined) {
      const weaponArmPivot = weaponUpperArm.parent instanceof THREE.Bone
        ? weaponUpperArm.parent
        : weaponUpperArm;
      const weaponShoulder = weaponArmPivot.getWorldPosition(new THREE.Vector3());
      const weaponWrist = weaponHand.getWorldPosition(new THREE.Vector3());
      const armLength = weaponShoulder.distanceTo(weaponWrist);
      const verticalOffset = wristHeightOffset;
      if (armLength > Math.abs(verticalOffset) + 1e-4) {
        const horizontalDirection = weaponWrist.sub(weaponShoulder);
        horizontalDirection.y = 0;
        if (horizontalDirection.lengthSq() <= 1e-8) horizontalDirection.set(0, 0, 1);
        horizontalDirection.normalize();
        const horizontalReach = Math.sqrt(armLength ** 2 - verticalOffset ** 2);
        const desiredWeaponWrist = weaponShoulder
          .addScaledVector(horizontalDirection, horizontalReach)
          .add(new THREE.Vector3(0, verticalOffset, 0));
        this.rotateArmToward(weaponArmPivot, weaponHand, desiredWeaponWrist);
      }
    }

    const maximumReach = upperArmLength + forearmLength - 0.025;
    for (let iteration = 0; iteration < 8; iteration++) {
      this.model.updateWorldMatrix(true, true);
      const currentTarget = target.getWorldPosition(new THREE.Vector3());
      const currentShoulder = upperArm.getWorldPosition(new THREE.Vector3());
      const offset = currentTarget.sub(currentShoulder);
      const distance = offset.length();
      if (distance <= maximumReach) break;

      const correction = offset.normalize().multiplyScalar(distance - maximumReach);
      if (wristHeightOffset !== undefined) {
        correction.y = 0;
        if (correction.lengthSq() <= 1e-8) break;
      }
      const weaponShoulder = weaponUpperArm.getWorldPosition(new THREE.Vector3());
      const currentWeaponWrist = weaponHand.getWorldPosition(new THREE.Vector3());
      const desiredWeaponWrist = currentWeaponWrist.sub(correction);
      const desiredArmDirection = desiredWeaponWrist.sub(weaponShoulder).normalize();
      const currentArmReach = weaponShoulder.distanceTo(weaponHand.getWorldPosition(new THREE.Vector3()));
      this.rotateArmToward(
        weaponUpperArm,
        weaponHand,
        weaponShoulder.addScaledVector(desiredArmDirection, currentArmReach),
      );
    }

    this.model.updateWorldMatrix(true, true);
    this.positionArmAt(upperArm, forearm, hand, target.getWorldPosition(new THREE.Vector3()));
    this.model.updateWorldMatrix(true, true);
  }

  private positionArmAt(
    upperArm: THREE.Bone,
    forearm: THREE.Bone,
    hand: THREE.Bone,
    targetPosition: THREE.Vector3,
  ): void {
    const shoulderPosition = upperArm.getWorldPosition(new THREE.Vector3());
    const elbowPosition = forearm.getWorldPosition(new THREE.Vector3());
    const wristPosition = hand.getWorldPosition(new THREE.Vector3());
    const upperArmLength = shoulderPosition.distanceTo(elbowPosition);
    const forearmLength = elbowPosition.distanceTo(wristPosition);
    const targetOffset = targetPosition.sub(shoulderPosition);
    const targetDistance = targetOffset.length();
    if (upperArmLength <= 1e-6 || forearmLength <= 1e-6 || targetDistance <= 1e-6) return;

    const minimumReach = Math.abs(upperArmLength - forearmLength) + 1e-4;
    const maximumReach = upperArmLength + forearmLength - 1e-4;
    const clampedDistance = THREE.MathUtils.clamp(targetDistance, minimumReach, maximumReach);
    const direction = targetOffset.normalize();
    const currentBend = elbowPosition.sub(shoulderPosition);
    const bendDirection = currentBend
      .addScaledVector(direction, -currentBend.dot(direction));
    if (bendDirection.lengthSq() <= 1e-8) {
      bendDirection.crossVectors(direction, new THREE.Vector3(0, 1, 0));
      if (bendDirection.lengthSq() <= 1e-8) bendDirection.set(1, 0, 0);
    }
    bendDirection.normalize();
    const alongArm = (upperArmLength ** 2 - forearmLength ** 2 + clampedDistance ** 2)
      / (2 * clampedDistance);
    const bendHeight = Math.sqrt(Math.max(0, upperArmLength ** 2 - alongArm ** 2));
    const desiredElbow = shoulderPosition.clone()
      .addScaledVector(direction, alongArm)
      .addScaledVector(bendDirection, bendHeight);
    const desiredWrist = shoulderPosition.clone().addScaledVector(direction, clampedDistance);

    this.pointBoneSegmentAt(upperArm, forearm, desiredElbow.sub(shoulderPosition));
    this.model.updateWorldMatrix(true, true);
    const updatedElbow = forearm.getWorldPosition(new THREE.Vector3());
    this.pointBoneSegmentAt(forearm, hand, desiredWrist.sub(updatedElbow));
    this.model.updateWorldMatrix(true, true);
  }

  private rotateArmToward(
    upperArm: THREE.Bone,
    hand: THREE.Bone,
    targetPosition: THREE.Vector3,
  ): void {
    if (!upperArm.parent) return;
    this.model.updateWorldMatrix(true, true);
    const upperArmPosition = upperArm.getWorldPosition(new THREE.Vector3());
    const handPosition = hand.getWorldPosition(new THREE.Vector3());
    const currentDirection = handPosition.sub(upperArmPosition).normalize();
    const targetDirection = targetPosition.sub(upperArmPosition).normalize();
    if (currentDirection.lengthSq() <= 1e-8 || targetDirection.lengthSq() <= 1e-8) return;

    const correction = new THREE.Quaternion().setFromUnitVectors(currentDirection, targetDirection);
    const worldRotation = upperArm.getWorldQuaternion(new THREE.Quaternion()).premultiply(correction);
    const parentRotation = upperArm.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    upperArm.quaternion.copy(parentRotation.multiply(worldRotation));
    this.model.updateWorldMatrix(true, true);
  }

  private pointBoneSegmentAt(bone: THREE.Bone, child: THREE.Bone, direction: THREE.Vector3): void {
    if (!bone.parent || direction.lengthSq() <= 1e-8) return;
    this.model.updateWorldMatrix(true, true);
    const bonePosition = bone.getWorldPosition(new THREE.Vector3());
    const childPosition = child.getWorldPosition(new THREE.Vector3());
    const currentDirection = childPosition.sub(bonePosition).normalize();
    const correction = new THREE.Quaternion().setFromUnitVectors(currentDirection, direction.normalize());
    const worldRotation = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(correction);
    const parentRotation = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    bone.quaternion.copy(parentRotation.multiply(worldRotation));
    this.model.updateWorldMatrix(true, true);
  }

  private stopOverlay(duration: number): void {
    this.activeAttackAction?.fadeOut(duration);
    this.activeAttackAction = null;
    this.activeOverlayState = null;
  }

  private playTransient(state: ActorAnimationState, sequence: number): void {
    const action = this.resolveAction(state, sequence);
    if (!action) return;
    if (this.activeAction === action
      && this.activeTransient === state
      && state !== 'hit'
      && (state === 'block' || action.isRunning() && action.time < action.getClip().duration - 0.04)) return;
    this.activeAction?.fadeOut(0.12);
    action.reset();
    action.timeScale = state === 'hit' ? this.hitClipTimeScale : 1;
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.fadeIn(0.12).play();
    this.activeAction = action;
    this.activeTransient = state;
  }

  private playLoop(state: ActorAnimationState): void {
    const action = this.resolveAction(state, 0);
    if (!action) {
      this.activeAction?.fadeOut(0.18);
      this.activeAction = null;
      return;
    }
    if (action === this.activeAction) return;
    this.activeAction?.fadeOut(0.18);
    action.reset();
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
    action.fadeIn(0.18).play();
    this.activeAction = action;
  }

  private resolveAction(state: ActorAnimationState, sequence: number): THREE.AnimationAction | null {
    const mapping = this.config.animations[state];
    if (!mapping) return null;
    const clipName = typeof mapping === 'string'
      ? mapping
      : mapping.length > 0 ? mapping[sequence % mapping.length] : undefined;
    if (!clipName || !this.animationByName.has(clipName)) return null;
    let action = this.actions.get(clipName);
    if (!action) {
      const clip = this.animationByName.get(clipName);
      if (!clip) return null;
      action = this.mixer.clipAction(clip);
      this.actions.set(clipName, action);
    }
    return action;
  }
}