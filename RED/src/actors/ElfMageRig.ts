import * as THREE from 'three';
import type { AssetManager, LoadedModel } from '../core/AssetManager';
import type { CharacterRig } from './CharacterRig';

const REQUIRED_BONES = [
  'root',
  'pelvis',
  'spine_01',
  'spine_02',
  'chest',
  'neck',
  'head',
  'clavicle_R',
  'upperarm_R',
  'forearm_R',
  'hand_R',
  'clavicle_L',
  'upperarm_L',
  'forearm_L',
  'hand_L',
  'thigh_R',
  'calf_R',
  'foot_R',
  'toe_R',
  'thigh_L',
  'calf_L',
  'foot_L',
  'toe_L',
] as const;

export class ElfMageRig implements CharacterRig {
  readonly model = new THREE.Group();
  readonly weaponSocket = new THREE.Group();
  private readonly bones = new Map<string, THREE.Bone>();
  private readonly bindPose = new Map<string, THREE.Quaternion>();
  private movementBlend = 0;
  private sprintBlend = 0;
  private jumpBlend = 0;
  private dodgeBlend = 0;
  private castBlend = 0;
  private castElapsed = 0;
  private castRecoveryRemaining = 0;
  private attackBlend = 0;
  private attackProgress = 1;
  private attackSequence = 0;
  private previousAttacking = false;
  private previousCasting = false;
  private hitBlend = 0;
  private blockBlend = 0;
  private disposed = false;
  private time = 0;

  constructor(
    private readonly loaded: LoadedModel,
    targetHeight: number,
    private readonly assets: AssetManager,
  ) {
    const bounds = new THREE.Box3().setFromObject(loaded.scene);
    const size = bounds.getSize(new THREE.Vector3());
    if (!Number.isFinite(size.y) || size.y <= 0 || targetHeight <= 0) {
      throw new Error('The rigged Elf model has invalid bounds or target height.');
    }

    let skinnedMeshCount = 0;
    loaded.scene.traverse((object) => {
      if (object instanceof THREE.Bone) this.bones.set(object.name, object);
      if (!(object instanceof THREE.SkinnedMesh)) return;
      skinnedMeshCount++;
      object.castShadow = true;
      object.receiveShadow = true;
    });
    if (skinnedMeshCount === 0) throw new Error('The Elf model has no skinned mesh.');
    const missingBones = REQUIRED_BONES.filter((name) => !this.bones.has(name));
    if (missingBones.length) throw new Error(`The Elf skeleton is missing required bones: ${missingBones.join(', ')}.`);
    for (const [name, bone] of this.bones) this.bindPose.set(name, bone.quaternion.clone());

    const center = bounds.getCenter(new THREE.Vector3());
    loaded.scene.position.set(-center.x, -bounds.min.y, -center.z);
    this.model.scale.setScalar(targetHeight / size.y);
    this.model.add(loaded.scene);
    this.model.updateMatrixWorld(true);

    const hand = this.bones.get('hand_R')!;
    const handWorld = hand.getWorldQuaternion(new THREE.Quaternion());
    const modelWorld = this.model.getWorldQuaternion(new THREE.Quaternion());
    this.weaponSocket.name = 'ElfWeaponSocket';
    this.weaponSocket.position.set(0, 0.065, 0);
    this.weaponSocket.quaternion.copy(handWorld.invert().multiply(modelWorld));
    hand.add(this.weaponSocket);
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
    _attackSequence = 0,
    casting = false,
    dodging = false,
  ): void {
    if (this.disposed) return;
    this.time += delta;
    this.movementBlend = THREE.MathUtils.damp(this.movementBlend, Math.min(1, movement), 9, delta);
    this.sprintBlend = THREE.MathUtils.damp(this.sprintBlend, movement > 0.01 || sprinting ? 1 : 0, 8, delta);
    this.jumpBlend = THREE.MathUtils.damp(this.jumpBlend, jumping ? 1 : 0, 12, delta);
    this.dodgeBlend = THREE.MathUtils.damp(this.dodgeBlend, dodging ? 1 : 0, 18, delta);
    this.castBlend = THREE.MathUtils.damp(this.castBlend, casting ? 1 : 0, 15, delta);
    if (casting && !this.previousCasting) {
      this.castElapsed = 0;
      this.castRecoveryRemaining = 0;
    }
    if (casting) {
      this.castElapsed = Math.min(0.58, this.castElapsed + delta);
    } else if (this.previousCasting) {
      this.castRecoveryRemaining = 0.18;
    } else {
      this.castRecoveryRemaining = Math.max(0, this.castRecoveryRemaining - delta);
    }
    const castProgress = THREE.MathUtils.clamp(this.castElapsed / 0.58, 0, 1);
    const castAnticipation = casting
      ? 1 - THREE.MathUtils.smoothstep(castProgress, 0.08, 0.34)
      : 0;
    const castRelease = (casting
      ? THREE.MathUtils.smoothstep(castProgress, 0.58, 1)
      : this.castRecoveryRemaining / 0.18) * this.castBlend;
    const castPower = this.castBlend;
    this.previousCasting = casting;
    if (attacking && !this.previousAttacking) {
      this.attackSequence = _attackSequence % 3;
      this.attackProgress = 0;
    }
    this.previousAttacking = attacking;
    if (this.attackProgress < 1) {
      const attackDuration = [0.54, 0.59, 0.68][this.attackSequence];
      this.attackProgress = Math.min(1, this.attackProgress + delta / attackDuration);
    }
    this.attackBlend = this.attackProgress < 1
      ? 1 - THREE.MathUtils.smoothstep(this.attackProgress, 0.78, 1)
      : 0;
    this.hitBlend = THREE.MathUtils.damp(this.hitBlend, takingDamage ? 1 : 0, 20, delta);
    this.blockBlend = THREE.MathUtils.damp(this.blockBlend, blocking ? 1 : 0, 12, delta);

    for (const [name, bone] of this.bones) {
      const bind = this.bindPose.get(name);
      if (bind) bone.quaternion.copy(bind);
    }

    const gaitSpeed = THREE.MathUtils.lerp(7, 11, this.sprintBlend);
    const stride = this.movementBlend * THREE.MathUtils.lerp(0.48, 0.82, this.sprintBlend);
    const gait = this.time * gaitSpeed;
    const rightStep = Math.sin(gait) * stride;
    const leftStep = Math.sin(gait + Math.PI) * stride;
    const jump = this.jumpBlend;
    const dodge = this.dodgeBlend;
    const attack = this.attackBlend;
    const block = this.blockBlend;
    const anticipation = 1 - THREE.MathUtils.smoothstep(this.attackProgress, 0, 0.31);
    const swing = Math.sin(Math.PI * THREE.MathUtils.clamp((this.attackProgress - 0.19) / 0.62, 0, 1));
    const attackFade = this.attackBlend;
    let chestAttackX = 0;
    let chestAttackY = 0;
    let chestAttackZ = 0;
    let shoulderAttackX = 0;
    let shoulderAttackY = 0;
    let shoulderAttackZ = 0;
    let forearmAttackX = 0;
    let forearmAttackY = 0;
    let supportShoulderAttackY = 0;
    let supportForearmAttackY = 0;
    let handAttackY = 0;
    let handAttackZ = 0;
    if (this.attackSequence === 0) {
      chestAttackX = (0.22 * anticipation - 0.2 * swing) * attackFade;
      chestAttackY = (-0.24 * anticipation + 0.32 * swing) * attackFade;
      chestAttackZ = -0.16 * anticipation * attackFade;
      shoulderAttackX = (1.05 * anticipation - 1.45 * swing) * attackFade;
      shoulderAttackY = (0.55 * anticipation - 0.55 * swing) * attackFade;
      shoulderAttackZ = 0.45 * swing * attackFade;
      forearmAttackX = (0.72 * anticipation - 1.15 * swing) * attackFade;
      forearmAttackY = 0.15 * swing * attackFade;
      supportShoulderAttackY = (0.2 * anticipation - 0.65 * swing) * attackFade;
      supportForearmAttackY = (0.12 * anticipation - 0.35 * swing) * attackFade;
      handAttackY = -0.28 * swing * attackFade;
      handAttackZ = 0.15 * swing * attackFade;
    } else if (this.attackSequence === 1) {
      chestAttackX = (0.14 * anticipation - 0.12 * swing) * attackFade;
      chestAttackY = (-0.4 * anticipation + 0.48 * swing) * attackFade;
      chestAttackZ = 0.25 * swing * attackFade;
      shoulderAttackX = (0.95 * anticipation - 1.25 * swing) * attackFade;
      shoulderAttackY = (0.65 * anticipation - 0.8 * swing) * attackFade;
      shoulderAttackZ = (0.2 * anticipation - 0.55 * swing) * attackFade;
      forearmAttackX = (0.6 * anticipation - 0.95 * swing) * attackFade;
      forearmAttackY = 0.3 * swing * attackFade;
      supportShoulderAttackY = (-0.25 * anticipation + 0.7 * swing) * attackFade;
      supportForearmAttackY = (-0.15 * anticipation + 0.4 * swing) * attackFade;
      handAttackY = 0.38 * swing * attackFade;
      handAttackZ = -0.25 * swing * attackFade;
    } else {
      chestAttackX = (0.3 * anticipation - 0.38 * swing) * attackFade;
      chestAttackY = (-0.35 * anticipation + 0.48 * swing) * attackFade;
      chestAttackZ = 0.1 * swing * attackFade;
      shoulderAttackX = (1.55 * anticipation - 1.35 * swing) * attackFade;
      shoulderAttackY = (0.8 * anticipation - 1 * swing) * attackFade;
      shoulderAttackZ = (-0.28 * anticipation + 0.35 * swing) * attackFade;
      forearmAttackX = (-0.25 * anticipation - 1.05 * swing) * attackFade;
      forearmAttackY = 0.7 * swing * attackFade;
      supportShoulderAttackY = (0.35 * anticipation - 1 * swing) * attackFade;
      supportForearmAttackY = (0.2 * anticipation - 0.55 * swing) * attackFade;
      handAttackY = -0.25 * swing * attackFade;
      handAttackZ = 0.32 * swing * attackFade;
    }

    this.pose(
      'pelvis',
      -0.035 * Math.abs(rightStep) - 0.035 * castAnticipation - 0.025 * castRelease,
      0,
      Math.sin(gait * 0.5) * stride * 0.035,
    );
    this.pose(
      'spine_01',
      -0.025 * this.sprintBlend - 0.12 * jump - 0.08 * castPower - 0.06 * castRelease,
      Math.sin(gait * 0.5) * stride * 0.025 + 0.08 * castRelease,
      -0.2 * dodge + 0.04 * castAnticipation,
    );
    this.pose('spine_02', -0.09 * castPower - 0.08 * jump - 0.06 * castRelease, 0, 0.12 * dodge);
    this.pose(
      'chest',
      -0.2 * castPower - 0.08 * castAnticipation - 0.12 * castRelease
        - 0.05 * jump + 0.12 * this.hitBlend + chestAttackX,
      0.12 * castPower + 0.14 * castAnticipation + 0.2 * castRelease + chestAttackY,
      -0.32 * dodge + 0.08 * block + 0.06 * castRelease + chestAttackZ,
    );
    this.pose('neck', -0.06 * castPower + 0.06 * this.hitBlend, 0, 0);
    this.pose('head', Math.sin(this.time * 1.15) * 0.012, Math.sin(this.time * 0.65) * 0.025, 0);

    this.pose('thigh_R', rightStep * 0.72 - 0.12 * jump + 0.22 * dodge, 0, -0.08 * dodge);
    this.pose('thigh_L', leftStep * 0.72 - 0.12 * jump - 0.22 * dodge, 0, 0.08 * dodge);
    this.pose('calf_R', Math.max(0, -rightStep) * 0.78 + 0.24 * jump, 0, 0);
    this.pose('calf_L', Math.max(0, -leftStep) * 0.78 + 0.24 * jump, 0, 0);
    this.pose('foot_R', -rightStep * 0.24 - 0.12 * jump, 0, 0);
    this.pose('foot_L', -leftStep * 0.24 - 0.12 * jump, 0, 0);

    this.pose(
      'upperarm_R',
      -rightStep * 0.52 - 0.58 * jump - 1.25 * castPower
        - 0.18 * castAnticipation - 0.38 * castRelease + 0.24 * attack + shoulderAttackX,
      shoulderAttackY,
      -0.12 * block + shoulderAttackZ,
    );
    this.pose(
      'forearm_R',
      -0.18 * Math.max(0, rightStep) - 0.3 * jump - 0.62 * castPower
        - 0.2 * castAnticipation + 0.28 * castRelease - 0.24 * attack + forearmAttackX,
      -0.12 * castAnticipation - 0.1 * castRelease + forearmAttackY,
      -0.12 * block,
    );
    this.pose(
      'hand_R',
      0.1 * castPower + 0.06 * castRelease,
      -0.14 * castPower - 0.08 * castRelease + handAttackY,
      0.08 * castRelease + handAttackZ,
    );
    this.pose(
      'upperarm_L',
      -leftStep * 0.52 - 0.58 * jump - 0.5 * castPower
        - 0.18 * castAnticipation - 0.28 * castRelease - 0.2 * dodge - 0.8 * swing * attackFade,
      supportShoulderAttackY,
      0.12 * block + 0.08 * castRelease,
    );
    this.pose(
      'forearm_L',
      -0.18 * Math.max(0, leftStep) - 0.3 * jump - 0.38 * castPower
        - 0.12 * castAnticipation + 0.1 * castRelease - 0.45 * swing * attackFade,
      supportForearmAttackY,
      0.12 * block,
    );
    this.pose('hand_L', 0, 0, 0);

    if (dead) {
      this.pose('spine_01', 0.58, 0, -0.15);
      this.pose('head', 0.2, 0, 0);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.assets.releaseModel(this.loaded.scene);
    this.model.clear();
    this.bones.clear();
    this.bindPose.clear();
  }

  private pose(name: string, x: number, y: number, z: number): void {
    const bone = this.bones.get(name);
    const bind = this.bindPose.get(name);
    if (!bone || !bind) return;
    bone.quaternion.copy(bind).multiply(
      new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ')),
    ).normalize();
  }
}
