import * as THREE from 'three';
import * as RAPIER from '@dimforge/rapier3d-compat';
import type { AssetManager, LoadedModel } from '../core/AssetManager';
import type { Attributes, CharacterData } from '../core/types';
import {
  PLAYER_ELF_MAGE_ASSETS,
  PLAYER_CHARACTER_ASSETS,
  type ElfMageAssetConfig,
} from '../actors/CharacterAssetConfig';
import { CameraManager } from './CameraManager';
import { createCharacterRig, type CharacterRig } from '../actors/CharacterRig';
import {
  GLTFCharacterRig,
  type AttackAnimationTiming,
  type RiggedCharacterAssetConfig,
} from '../actors/GLTFCharacterRig';
import { createDwarfCombatAnimations } from '../actors/DwarfCombatAnimations';
import { ElfMageRig } from '../actors/ElfMageRig';
import { disposeActorModel } from '../actors/ActorGeometry';
import {
  getWeaponAssetConfig,
  type WeaponAttachmentConfig,
  type WeaponCategory,
} from './WeaponConfig';
import {
  attachWeaponMount,
  createOffHandGripTarget,
  createWeaponMount,
  filterWeaponVariant,
  getWeaponGripPlacement,
  orientDwarfAxeTipUp,
} from './WeaponMount';
import {
  dodgeTravelFraction,
  getDodgeDirection,
  isDodgeInvulnerable,
  PLAYER_DODGE_CONFIG,
  type DodgeDirection,
} from './DodgeConfig';
import { calculateHitReactionPose } from './HitReaction';
import type { WeaponBladePose } from '../game/SwordHitDetection';

function parseRetargetedClips(value: unknown): THREE.AnimationClip[] {
  if (!value || typeof value !== 'object') throw new Error('The Knight animation library is not a JSON object.');
  const payload = value as Record<string, unknown>;
  if (payload.source !== 'Quaternius Universal Animation Library' || payload.license !== 'CC0-1.0') {
    throw new Error('The Knight animation library source or license does not match the reviewed CC0 asset.');
  }
  if (!Array.isArray(payload.clips) || payload.clips.length === 0) {
    throw new Error('The Knight animation library does not contain any clips.');
  }
  const clips = payload.clips.map((value) => {
    if (!value || typeof value !== 'object') throw new Error('The Knight animation library contains an invalid clip.');
    const clip = value as Record<string, unknown>;
    if (typeof clip.name !== 'string'
      || typeof clip.duration !== 'number'
      || typeof clip.uuid !== 'string'
      || typeof clip.blendMode !== 'number'
      || !Array.isArray(clip.tracks)) {
      throw new Error('The Knight animation library contains a clip with invalid metadata or tracks.');
    }
    return THREE.AnimationClip.parse(clip as unknown as Parameters<typeof THREE.AnimationClip.parse>[0]);
  });
  if (new Set(clips.map((clip) => clip.name)).size !== clips.length) {
    throw new Error('The Knight animation library contains duplicate clip names.');
  }
  return clips;
}

export class Player {
  readonly model = new THREE.Group();
  readonly cameraManager: CameraManager;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  health: number;
  stamina: number;
  mana: number;
  movementMultiplier = 1;
  blocking = false;
  private verticalSpeed = 0;
  private attackPending = false;
  private heavyAttackPending = false;
  private damagePending = false;
  private hitStopRemaining = 0;
  private readonly capsuleRadius: number;
  private readonly capsuleHalfHeight: number;
  private visualRig!: CharacterRig;
  private attackTrail!: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  private firstPersonAttackTrail!: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  private firstPersonWeapon!: THREE.Group;
  private attackTrailMaterial!: THREE.MeshBasicMaterial;
  private firstPersonProceduralSword!: THREE.Group;
  private defaultWeaponParts: THREE.Object3D[] = [];
  private thirdPersonWeapon: {
    loaded: LoadedModel;
    root: THREE.Group;
    gripToTip: THREE.Vector3;
    worldScale: number;
    attachment: WeaponAttachmentConfig;
    category: WeaponCategory;
    bladeHilt: THREE.Vector3;
    bladeTip: THREE.Vector3;
    twoHandGripSupported: boolean;
    offHandGrip: THREE.Object3D | null;
  } | null = null;
  private firstPersonImportedWeapon: { loaded: LoadedModel; root: THREE.Group } | null = null;
  private weaponLoadSequence = 0;
  private weaponSocketName = 'WeaponSocket';
  private equippedWeaponName: string | null = null;
  private attackEffectRemaining = 0;
  private attackEffectDuration = 0.42;
  private attackSequence = 0;
  private currentAttackTiming: AttackAnimationTiming = {
    duration: 0.42,
    hitStart: 0.1848,
    hitEnd: 0.2248,
    damageMultiplier: 1,
  };
  private attackTimings: RiggedCharacterAssetConfig['attackTimings'];
  private hitReactionRemaining = 0;
  private spellCastRemaining = 0;
  private readonly spellCastDuration = 0.58;
  private dodgeRemaining = 0;
  private dodgeElapsed = 0;
  private dodgeDuration = 0;
  private dodgeDistance = 0;
  private dodgeCooldownRemaining = 0;
  private staminaRecoveryDelayRemaining = 0;
  private dodgeDirectionName: DodgeDirection | null = null;
  private readonly dodgeDirection = new THREE.Vector3();
  private readonly lastPhysicsPosition = new THREE.Vector3();
  private readonly rapierLinearVelocity = new THREE.Vector3();
  private readonly observedLinearVelocity = new THREE.Vector3();
  private readonly horizontalVelocity = new THREE.Vector3();
  private lastMoveInput = { x: 0, y: 0 };
  private lastDesiredMovement = { x: 0, y: 0, z: 0 };
  private lastComputedMovement = { x: 0, y: 0, z: 0 };
  private lastComputedGrounded = false;
  private facingInitialized = false;
  private lastComputedCollisions: Array<{
    colliderHandle: number;
    label: string;
    toi: number;
    normal: { x: number; y: number; z: number };
  }> = [];
  private movementPoseState = 'Idle';
  private elapsed = 0;
  private disposed = false;

  constructor(
    private readonly physics: RAPIER.World,
    private readonly camera: THREE.PerspectiveCamera,
    readonly character: CharacterData,
    initialPosition: THREE.Vector3,
    private readonly groundHeightAt: (x: number, z: number) => number = () => 0,
    private readonly assets?: AssetManager,
  ) {
    this.health = character.attributes.health;
    this.stamina = character.attributes.stamina;
    this.mana = character.attributes.mana;
    this.capsuleRadius = character.race === 'Dwarf' ? 0.33 : character.race === 'Elf' ? 0.36 : 0.38;
    this.capsuleHalfHeight = character.race === 'Dwarf' ? 0.37 : character.race === 'Elf' ? 0.57 : 0.52;
    const bodyHeight = this.capsuleHalfHeight + this.capsuleRadius;
    this.body = physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
        initialPosition.x,
        this.groundHeightAt(initialPosition.x, initialPosition.z) + bodyHeight,
        initialPosition.z,
      ),
    );
    this.collider = physics.createCollider(
      RAPIER.ColliderDesc.capsule(this.capsuleHalfHeight, this.capsuleRadius).setFriction(0),
      this.body,
    );
    this.body.userData = { kind: 'player', label: 'Player capsule' };
    this.lastPhysicsPosition.copy(this.body.translation());
    this.cameraManager = new CameraManager(camera, physics, this.collider.handle);
    const controller = physics.createCharacterController(0.04);
    controller.setSlideEnabled(true);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.enableAutostep(0.23, 0.28, true);
    this.controller = controller;
    this.createModel(initialPosition);
  }

  private readonly controller: RAPIER.KinematicCharacterController;

  private createModel(initialPosition: THREE.Vector3): void {
    const actorConfig = PLAYER_CHARACTER_ASSETS[this.character.race];
    this.visualRig = actorConfig?.proceduralFallback === false
      ? { model: new THREE.Group(), update: () => undefined }
      : createCharacterRig(this.character.race);
    this.model.add(this.visualRig.model);
    this.captureDefaultWeaponParts(this.visualRig.model);
    const elfMageConfig = PLAYER_ELF_MAGE_ASSETS[this.character.race];
    if (elfMageConfig && this.assets) {
      this.visualRig.model.visible = false;
      void this.loadElfMageModel(elfMageConfig, this.assets);
    } else if (actorConfig && this.assets) {
      this.visualRig.model.visible = false;
      void this.loadImportedModel(actorConfig, this.assets);
    }
    this.attackTrailMaterial = new THREE.MeshBasicMaterial({
      color: 0xe7ca82,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.attackTrail = new THREE.Mesh(
      new THREE.TorusGeometry(0.96, 0.06, 8, 36, Math.PI * 1.12),
      this.attackTrailMaterial,
    );
    this.attackTrail.position.set(0, -0.32, 0.08);
    this.attackTrail.rotation.set(0, 0, -1.08);
    this.attackTrail.visible = false;
    this.attackTrail.castShadow = false;
    this.attackTrail.receiveShadow = false;
    const weaponSocket = this.visualRig.model.getObjectByName('WeaponSocket') ?? this.visualRig.model;
    weaponSocket.add(this.attackTrail);
    this.firstPersonAttackTrail = new THREE.Mesh(this.attackTrail.geometry, this.attackTrailMaterial);
    this.firstPersonAttackTrail.position.set(0.42, -0.2, -0.72);
    this.firstPersonAttackTrail.rotation.set(0, 0, -1.08);
    this.firstPersonAttackTrail.visible = false;
    this.camera.add(this.firstPersonAttackTrail);
    this.createFirstPersonWeapon();
    this.model.position.set(
      initialPosition.x,
      this.groundHeightAt(initialPosition.x, initialPosition.z),
      initialPosition.z,
    );
    const equippedWeapon = this.character.equipment.find((item) => item === 'Worn sword' || getWeaponAssetConfig(item))
      ?? 'Worn sword';
    if (!elfMageConfig && !actorConfig) {
      void this.equipWeapon(equippedWeapon).catch((error: unknown) => {
        console.error(`Could not load equipped weapon "${equippedWeapon}".`, error);
      });
    }
  }

  private async loadElfMageModel(config: ElfMageAssetConfig, assets: AssetManager): Promise<void> {
    let loaded: LoadedModel;
    try {
      loaded = await assets.loadModel(config.path, () => new THREE.Group());
    } catch (error) {
      if (!this.disposed) {
          this.visualRig.model.visible = true;
          console.warn(`Keeping the procedural ${this.character.race} model: ${config.path} could not be loaded.`, error);
      }
      return;
    }
    if (this.disposed) {
      assets.releaseModel(loaded.scene);
      return;
    }

    let mageRig: ElfMageRig;
    try {
      mageRig = new ElfMageRig(loaded, config.targetHeight, assets);
    } catch (error) {
      assets.releaseModel(loaded.scene);
      this.visualRig.model.visible = true;
      console.warn(`Keeping the procedural ${this.character.race} model: ${config.path} was rejected.`, error);
      return;
    }

    const previousRig = this.visualRig;
    const equippedConfig = this.equippedWeaponName
      ? getWeaponAssetConfig(this.equippedWeaponName)
      : null;
    this.weaponSocketName = equippedConfig?.attachment.socketName === 'hand_R'
      ? 'hand_R'
      : 'ElfWeaponSocket';
    this.attackTrail.removeFromParent();
    mageRig.weaponSocket.add(this.attackTrail);
    this.model.remove(previousRig.model);
    this.visualRig = mageRig;
    this.model.add(mageRig.model);
    this.captureDefaultWeaponParts(mageRig.model, this.weaponSocketName);
    this.mountThirdPersonWeapon(mageRig.model, this.weaponSocketName);
    if (previousRig.dispose) previousRig.dispose();
    else disposeActorModel(previousRig.model);
    const equippedWeapon = this.character.equipment.find((item) =>
      item === 'Worn sword' || getWeaponAssetConfig(item),
    ) ?? 'Worn sword';
    void this.equipWeapon(equippedWeapon).catch((error: unknown) => {
      console.error(`Could not load equipped weapon "${equippedWeapon}".`, error);
    });
  }

  get canCastArcane(): boolean {
    return this.character.characterClass === 'mage'
      && this.character.race === 'Elf'
      && this.equippedWeaponName === 'Crystal Staff'
      && this.thirdPersonWeapon !== null
      && this.firstPersonImportedWeapon !== null;
  }

  get facingYaw(): number {
    return this.model.rotation.y;
  }

  get isCasting(): boolean {
    return this.spellCastRemaining > 0;
  }

  get isDodging(): boolean {
    return this.dodgeRemaining > 0;
  }

  get dodgeCooldown(): number {
    return this.dodgeCooldownRemaining;
  }

  get isInvulnerable(): boolean {
    return this.isDodging && isDodgeInvulnerable(this.dodgeElapsed);
  }

  startSpellCast(): number | null {
    if (!this.canCastArcane || this.spellCastRemaining > 0 || this.dodgeRemaining > 0 || this.blocking) return null;
    this.spellCastRemaining = this.spellCastDuration;
    return this.spellCastDuration;
  }

  cancelSpellCast(): void {
    this.spellCastRemaining = 0;
  }

  spendMana(amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0 || this.mana < amount) return false;
    this.mana -= amount;
    return true;
  }

  staffTipWorldPosition(): THREE.Vector3 | null {
    if (!this.canCastArcane) return null;
    const firstPerson = this.cameraManager.mode === 'first-person';
    const weaponRoot = firstPerson
      ? this.firstPersonImportedWeapon?.root
      : this.thirdPersonWeapon?.root;
    if (!weaponRoot) return null;
    weaponRoot.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3().setFromObject(weaponRoot);
    if (bounds.isEmpty()) return null;
    const center = bounds.getCenter(new THREE.Vector3());
    center.y = bounds.max.y;
    return center;
  }

  startDodge(move: { x: number; y: number }, cameraYaw: number): boolean {
    if (this.health <= 0
      || this.dodgeRemaining > 0
      || this.dodgeCooldownRemaining > 0
      || this.spellCastRemaining > 0
      || !this.controller.computedGrounded()
      || this.stamina < PLAYER_DODGE_CONFIG.staminaCost) return false;
    const dodgeDirection = getDodgeDirection(move);
    const config = PLAYER_DODGE_CONFIG.directions[dodgeDirection];
    this.blocking = false;
    this.attackPending = false;
    this.heavyAttackPending = false;
    this.attackEffectRemaining = 0;
    this.hitReactionRemaining = 0;
    const forward = new THREE.Vector3(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    const right = new THREE.Vector3(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    this.dodgeDirection.copy(forward).multiplyScalar(-move.y).add(right.multiplyScalar(move.x));
    if (Math.hypot(move.x, move.y) < 0.12) this.dodgeDirection.copy(forward).negate();
    this.dodgeDirection.normalize();
    this.stamina -= PLAYER_DODGE_CONFIG.staminaCost;
    this.dodgeDirectionName = dodgeDirection;
    this.dodgeElapsed = 0;
    this.dodgeDuration = config.duration;
    this.dodgeDistance = config.distance;
    this.dodgeRemaining = config.duration;
    this.dodgeCooldownRemaining = config.duration + PLAYER_DODGE_CONFIG.recoveryCooldown;
    this.staminaRecoveryDelayRemaining = config.duration + PLAYER_DODGE_CONFIG.staminaRecoveryDelay;
    return true;
  }

  private async loadImportedModel(config: RiggedCharacterAssetConfig, assets: AssetManager): Promise<void> {
    let loaded: LoadedModel;
    try {
      loaded = await assets.loadModel(config.path, () => new THREE.Group());
    } catch (error) {
      if (!this.disposed) {
        if (config.proceduralFallback === false) {
          console.error(`Could not load the ${this.character.race} character model: ${config.path}.`, error);
        } else {
          this.visualRig.model.visible = true;
          console.warn(`Keeping the procedural ${this.character.race} model: ${config.path} could not be loaded.`, error);
        }
      }
      return;
    }

    let runtimeConfig = config;
    let additionalClips: THREE.AnimationClip[] = [];
    if (config.animationLibraryPath) {
      try {
        const response = await fetch(assets.resolveAssetUrl(config.animationLibraryPath));
        if (!response.ok) {
          throw new Error(`Could not load Knight animation library: HTTP ${response.status}.`);
        }
        additionalClips = parseRetargetedClips(await response.json() as unknown);
      } catch (error) {
        console.warn(
          `Using the original Knight animation set because "${config.animationLibraryPath}" could not be loaded.`,
          error,
        );
        runtimeConfig = {
          ...config,
          animations: config.fallbackAnimations ?? {},
          attackTimings: undefined,
        };
      }
    }
    if (this.disposed) {
      assets.releaseModel(loaded.scene);
      return;
    }

    let importedRig: GLTFCharacterRig;
    try {
      const weaponSocketName = runtimeConfig.weaponSocketName ?? 'WeaponSocket';
      if (!(loaded.scene.getObjectByName(weaponSocketName) instanceof THREE.Bone)) {
        throw new Error(`The weapon socket "${weaponSocketName}" is not a bone in the character model.`);
      }
      if (this.character.race === 'Dwarf') {
        additionalClips = createDwarfCombatAnimations(loaded.scene);
      }
      importedRig = new GLTFCharacterRig(loaded, runtimeConfig, assets, additionalClips);
    } catch (error) {
      assets.releaseModel(loaded.scene);
      if (config.proceduralFallback === false) {
        console.error(`The ${this.character.race} character model was rejected: ${config.path}.`, error);
      } else {
        this.visualRig.model.visible = true;
        console.warn(`Keeping the procedural ${this.character.race} model: ${config.path} was rejected.`, error);
      }
      return;
    }

    const previousRig = this.visualRig;
    this.attackTimings = runtimeConfig.attackTimings;
    this.weaponSocketName = runtimeConfig.weaponSocketName ?? 'WeaponSocket';
    this.attackTrail.removeFromParent();
    const weaponSocket = importedRig.model.getObjectByName(runtimeConfig.weaponSocketName ?? 'WeaponSocket');
    if (!weaponSocket) throw new Error(`The weapon socket "${runtimeConfig.weaponSocketName ?? 'WeaponSocket'}" disappeared after rig setup.`);
    weaponSocket.add(this.attackTrail);
    this.model.remove(previousRig.model);
    this.visualRig = importedRig;
    this.model.add(importedRig.model);
    this.captureDefaultWeaponParts(importedRig.model, runtimeConfig.weaponSocketName ?? 'WeaponSocket');
    this.mountThirdPersonWeapon(importedRig.model, runtimeConfig.weaponSocketName ?? 'WeaponSocket');
    if (previousRig.dispose) previousRig.dispose();
    else disposeActorModel(previousRig.model);
    const equippedWeapon = this.character.equipment.find((item) => item === 'Worn sword' || getWeaponAssetConfig(item))
      ?? 'Worn sword';
    void this.equipWeapon(equippedWeapon).catch((error: unknown) => {
      console.error(`Could not load equipped weapon "${equippedWeapon}".`, error);
    });
  }

  private createFirstPersonWeapon(): void {
    const weapon = new THREE.Group();
    weapon.position.set(0.36, -0.34, -0.72);
    this.firstPersonWeapon = weapon;
    this.camera.add(weapon);

    const sleeve = new THREE.MeshStandardMaterial({ color: 0x35443a, roughness: 0.88 });
    const leather = new THREE.MeshStandardMaterial({ color: 0x493326, roughness: 0.76 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9ca8a7, roughness: 0.27, metalness: 0.84 });
    const edgeSteel = new THREE.MeshStandardMaterial({ color: 0xd1d4c8, roughness: 0.2, metalness: 0.9 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: 0x536061, roughness: 0.36, metalness: 0.82 });
    const brass = new THREE.MeshStandardMaterial({ color: 0x9b7840, roughness: 0.36, metalness: 0.7 });

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.32, 5, 10), sleeve);
    forearm.position.set(0.16, -0.28, 0.045);
    forearm.rotation.z = 2.58;
    weapon.add(forearm);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.093, 0.12, 12, 1, true), leather);
    cuff.position.set(0.075, -0.14, 0.02);
    cuff.rotation.z = 2.58;
    weapon.add(cuff);
    for (const offset of [-0.045, 0.045]) {
      const cuffTrim = new THREE.Mesh(new THREE.TorusGeometry(0.087, 0.008, 6, 16), brass);
      cuffTrim.position.set(0.075 + Math.sin(2.58) * offset, -0.14 + Math.cos(2.58) * offset, 0.02);
      cuffTrim.rotation.set(Math.PI / 2, 0, 2.58);
      weapon.add(cuffTrim);
    }

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), leather);
    hand.position.set(0.015, -0.045, 0.015);
    hand.scale.set(0.92, 0.78, 0.72);
    weapon.add(hand);

    const hilt = new THREE.Group();
    hilt.position.set(0.005, -0.08, -0.018);
    hilt.rotation.z = -0.12;
    const proceduralSword = new THREE.Group();
    proceduralSword.name = 'DefaultFirstPersonWeapon';
    this.firstPersonProceduralSword = proceduralSword;
    weapon.add(proceduralSword);
    proceduralSword.add(hilt);

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.032, 0.19, 12), leather);
    grip.position.y = -0.095;
    hilt.add(grip);
    for (let index = 0; index < 5; index++) {
      const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 5, 12), brass);
      wrap.position.y = -0.16 + index * 0.03;
      hilt.add(wrap);
    }

    const guardCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.2, -0.015, 0),
      new THREE.Vector3(-0.14, 0.035, 0),
      new THREE.Vector3(0, 0.045, 0),
      new THREE.Vector3(0.14, 0.035, 0),
      new THREE.Vector3(0.2, -0.015, 0),
    ]);
    hilt.add(new THREE.Mesh(new THREE.TubeGeometry(guardCurve, 24, 0.022, 8, false), brass));

    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.045, 0.055);
    bladeShape.lineTo(-0.078, 0.2);
    bladeShape.lineTo(-0.065, 0.78);
    bladeShape.lineTo(0, 1.04);
    bladeShape.lineTo(0.065, 0.78);
    bladeShape.lineTo(0.078, 0.2);
    bladeShape.lineTo(0.045, 0.055);
    bladeShape.closePath();
    const blade = new THREE.Mesh(
      new THREE.ExtrudeGeometry(bladeShape, {
        depth: 0.035,
        bevelEnabled: true,
        bevelSegments: 3,
        steps: 1,
        bevelSize: 0.012,
        bevelThickness: 0.012,
      }),
      steel,
    );
    blade.position.z = -0.02;
    hilt.add(blade);

    for (const side of [-1, 1]) {
      const edgeShape = new THREE.Shape();
      edgeShape.moveTo(side * 0.061, 0.22);
      edgeShape.lineTo(side * 0.052, 0.76);
      edgeShape.lineTo(side * 0.06, 0.72);
      edgeShape.lineTo(side * 0.07, 0.23);
      edgeShape.closePath();
      const edge = new THREE.Mesh(new THREE.ShapeGeometry(edgeShape), edgeSteel);
      edge.position.z = 0.023;
      hilt.add(edge);
    }

    const fullerShape = new THREE.Shape();
    fullerShape.moveTo(-0.012, 0.19);
    fullerShape.lineTo(0, 0.83);
    fullerShape.lineTo(0.012, 0.19);
    fullerShape.closePath();
    const fuller = new THREE.Mesh(new THREE.ShapeGeometry(fullerShape), darkSteel);
    fuller.position.set(0, 0, 0.024);
    hilt.add(fuller);

    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.046, 14, 10), brass);
    pommel.position.y = -0.205;
    hilt.add(pommel);
    const pommelInset = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), darkSteel);
    pommelInset.position.set(0, -0.205, 0.04);
    hilt.add(pommelInset);
  }

  async equipWeapon(item: string): Promise<boolean> {
    const sequence = ++this.weaponLoadSequence;
    const config = getWeaponAssetConfig(item);
    if (!config) {
      if (item !== 'Worn sword' || this.character.characterClass !== 'knight') return false;
      this.clearEquippedWeaponModels();
      this.equippedWeaponName = null;
      this.equippedWeaponName = item;
      return true;
    }
    if (!config.compatibleClasses.includes(this.character.characterClass)
      || (this.character.characterClass === 'mage' && this.character.race !== 'Elf')) return false;
    if (!this.assets) return false;
    if (item === this.equippedWeaponName) return true;

    const response = await fetch(this.assets.resolveAssetUrl(config.path), { method: 'HEAD' });
    if (!response.ok) {
      throw new Error(`Could not load weapon "${item}": HTTP ${response.status}.`);
    }

    const [thirdPerson, firstPerson] = await Promise.all([
      this.assets.loadModel(config.path, () => new THREE.Group()),
      this.assets.loadModel(config.path, () => new THREE.Group()),
    ]);
    const thirdPersonMeshCount = filterWeaponVariant(thirdPerson.scene, config.meshNamePrefix);
    const firstPersonMeshCount = filterWeaponVariant(firstPerson.scene, config.meshNamePrefix);
    const hasMeshes = (scene: THREE.Object3D): boolean => {
      let found = false;
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          found = true;
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      return found;
    };
    if (thirdPersonMeshCount === 0 || firstPersonMeshCount === 0
      || !hasMeshes(thirdPerson.scene) || !hasMeshes(firstPerson.scene)) {
      this.assets.releaseModel(thirdPerson.scene);
      this.assets.releaseModel(firstPerson.scene);
      throw new Error(`Weapon "${item}" contains no renderable meshes.`);
    }
    if (this.disposed || sequence !== this.weaponLoadSequence) {
      this.assets.releaseModel(thirdPerson.scene);
      this.assets.releaseModel(firstPerson.scene);
      return false;
    }

    let stagedThirdPersonRoot: THREE.Group | null = null;
    let firstPersonMount: ReturnType<typeof createWeaponMount>;
    let nextThirdPersonWeapon: NonNullable<Player['thirdPersonWeapon']>;
    try {
      const thirdPersonMount = createWeaponMount(thirdPerson.scene, config.attachment);
      stagedThirdPersonRoot = thirdPersonMount.root;
      const offHandGrip = config.twoHandGripSupported
        ? createOffHandGripTarget(
          thirdPersonMount,
          config.attachment.gripOffset,
          this.character.race === 'Dwarf' && config.category === 'axe' ? 0.16 : 0.22,
          this.character.race === 'Dwarf' && config.category === 'axe',
        )
        : null;
      firstPersonMount = createWeaponMount(
        firstPerson.scene,
        config.attachment,
        config.attachment.firstPersonScale,
      );
      nextThirdPersonWeapon = {
        loaded: thirdPerson,
        root: thirdPersonMount.root,
        gripToTip: thirdPersonMount.gripToTip,
        worldScale: thirdPersonMount.worldScale,
        attachment: config.attachment,
        category: config.category,
        bladeHilt: thirdPersonMount.bladeHilt,
        bladeTip: thirdPersonMount.bladeTip,
        twoHandGripSupported: config.twoHandGripSupported,
        offHandGrip,
      };
      this.mountThirdPersonWeapon(
        this.visualRig.model,
        config.attachment.socketName,
        nextThirdPersonWeapon,
      );
    } catch (error) {
      stagedThirdPersonRoot?.removeFromParent();
      this.assets.releaseModel(thirdPerson.scene);
      this.assets.releaseModel(firstPerson.scene);
      throw error;
    }

    this.clearEquippedWeaponModels();
    this.thirdPersonWeapon = nextThirdPersonWeapon;
    this.firstPersonImportedWeapon = { loaded: firstPerson, root: firstPersonMount.root };
    this.weaponSocketName = config.attachment.socketName;
    this.firstPersonWeapon.add(firstPersonMount.root);
    this.defaultWeaponParts.forEach((part) => { part.visible = false; });
    this.firstPersonProceduralSword.visible = false;
    this.equippedWeaponName = item;
    return true;
  }

  weaponBladePose(): WeaponBladePose | null {
    const weapon = this.thirdPersonWeapon;
    if (!weapon) return null;
    weapon.loaded.scene.updateWorldMatrix(true, false);
    return {
      hilt: weapon.loaded.scene.localToWorld(weapon.bladeHilt.clone()),
      tip: weapon.loaded.scene.localToWorld(weapon.bladeTip.clone()),
    };
  }

  get weaponDiagnostics() {
    const weapon = this.thirdPersonWeapon;
    if (!weapon) return null;
    weapon.root.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(weapon.root);
    const boundsCenter = bounds.getCenter(new THREE.Vector3());
    const boundsSize = bounds.getSize(new THREE.Vector3());
    const handPosition = weapon.root.parent?.getWorldPosition(new THREE.Vector3())
      ?? new THREE.Vector3();
    const gripPosition = weapon.root.getWorldPosition(new THREE.Vector3());
    const bladePose = this.weaponBladePose();
    const worldScale = weapon.root.getWorldScale(new THREE.Vector3());
    let meshCount = 0;
    let visibleMeshCount = 0;
    let hasValidGeometry = true;
    weapon.root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      meshCount++;
      const positions = object.geometry.getAttribute('position');
      if (!positions || positions.count === 0) hasValidGeometry = false;
      for (let parent: THREE.Object3D | null = object; parent; parent = parent.parent) {
        if (!parent.visible) return;
      }
      visibleMeshCount++;
    });
    return {
      name: this.equippedWeaponName ?? 'unknown',
      socketName: weapon.root.parent?.name ?? 'detached',
      handPosition,
      gripPosition,
      boundsCenter,
      boundsSize,
      hiltPosition: bladePose?.hilt ?? new THREE.Vector3(),
      tipPosition: bladePose?.tip ?? new THREE.Vector3(),
      centerDistance: boundsCenter.distanceTo(handPosition),
      worldScale,
      visible: weapon.root.visible && visibleMeshCount > 0,
      meshCount,
      visibleMeshCount,
      hasValidGeometry: hasValidGeometry && !bounds.isEmpty(),
    };
  }

  get weaponLoadDiagnostics() {
    const socket = this.visualRig.model.getObjectByName(this.weaponSocketName);
    const requestedWeapon = this.character.equipment.find(
      (item) => item === 'Worn sword' || getWeaponAssetConfig(item),
    ) ?? 'Worn sword';
    return {
      requestedWeapon,
      equippedWeapon: this.equippedWeaponName,
      socketName: this.weaponSocketName,
      socketType: socket?.type ?? 'missing',
    };
  }

  private captureDefaultWeaponParts(rig: THREE.Object3D, socketName = 'WeaponSocket'): void {
    const socket = rig.getObjectByName(socketName);
    this.defaultWeaponParts = socket?.children.filter((child) => child.name === 'DefaultWeapon') ?? [];
  }

  private mountThirdPersonWeapon(
    rig: THREE.Object3D,
    socketName = 'WeaponSocket',
    weapon = this.thirdPersonWeapon,
  ): void {
    if (!weapon) return;
    const socket = this.resolveWeaponSocket(rig, socketName);
    const placement = getWeaponGripPlacement(rig, socket, weapon.attachment);
    if (this.character.race === 'Dwarf'
      && weapon.category === 'axe'
      && weapon.twoHandGripSupported) {
      placement.direction.copy(orientDwarfAxeTipUp(rig, socket, placement.direction));
    }
    weapon.root.quaternion.setFromUnitVectors(
      weapon.gripToTip,
      placement.direction,
    );
    weapon.root.position.copy(placement.position);
    attachWeaponMount(weapon, socket);
    if (weapon === this.thirdPersonWeapon) {
      for (const part of this.defaultWeaponParts) part.visible = false;
    }
  }

  private resolveWeaponSocket(rig: THREE.Object3D, socketName: string): THREE.Object3D {
    let socket: THREE.Object3D | undefined;
    if (socketName === 'ElfWeaponSocket') {
      socket = rig.getObjectByName(socketName);
    } else if (socketName === 'hand_R') {
      if (this.character.race === 'Dwarf') {
        socket = rig.getObjectByName(PLAYER_CHARACTER_ASSETS.Dwarf?.weaponSocketName ?? 'RightHand');
      } else {
        socket = rig.getObjectByName('hand_R');
      }
    } else {
      socket = rig.getObjectByName(socketName);
    }
    if (!socket) throw new Error(`Could not attach the equipped weapon: "${socketName}" was not found.`);
    if (socketName === 'hand_R'
      && socket.name === 'hand_R'
      && !(socket instanceof THREE.Bone)) {
      throw new Error(`The selected Knight weapon socket "${socketName}" is not an animated bone.`);
    }
    if (this.character.race === 'Dwarf' && socketName === 'hand_R' && !(socket instanceof THREE.Bone)) {
      throw new Error('The selected Dwarf weapon socket "RightHand" is not an animated bone.');
    }
    return socket;
  }

  private clearEquippedWeaponModels(): void {
    if (this.thirdPersonWeapon) {
      this.thirdPersonWeapon.root.removeFromParent();
      this.assets?.releaseModel(this.thirdPersonWeapon.loaded.scene);
      this.thirdPersonWeapon = null;
    }
    if (this.firstPersonImportedWeapon) {
      this.firstPersonImportedWeapon.root.removeFromParent();
      this.assets?.releaseModel(this.firstPersonImportedWeapon.loaded.scene);
      this.firstPersonImportedWeapon = null;
    }
    this.defaultWeaponParts.forEach((part) => { part.visible = true; });
    if (this.firstPersonProceduralSword) this.firstPersonProceduralSword.visible = true;
  }

  update(
    delta: number,
    move: { x: number; y: number },
    cameraYaw: number,
    sprinting: boolean,
    jumping: boolean,
    look: { x: number; y: number },
  ): void {
    this.elapsed += delta;
    this.dodgeCooldownRemaining = Math.max(0, this.dodgeCooldownRemaining - delta);
    this.staminaRecoveryDelayRemaining = Math.max(0, this.staminaRecoveryDelayRemaining - delta);
    this.lastMoveInput = { ...move };
    const position = this.body.translation();
    const forward = new THREE.Vector3(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    const right = new THREE.Vector3(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    const direction = forward.multiplyScalar(-move.y).add(right.multiplyScalar(move.x));
    if (direction.lengthSq() > 0) direction.normalize();
    const dodging = this.isDodging;
    const movingInput = move.x * move.x + move.y * move.y > 0.01;
    const wantsSprint = sprinting && movingInput && this.dodgeRemaining <= 0;
    const canSprint = wantsSprint && this.stamina > 0;
    const movementConfig = PLAYER_CHARACTER_ASSETS[this.character.race];
    const speed = (movementConfig?.runSpeed ?? 7.5) * (canSprint ? 1.2 : 1) * this.movementMultiplier;
    const targetVelocity = movingInput
      ? direction.clone().multiplyScalar(speed)
      : new THREE.Vector3();
    const acceleration = targetVelocity.lengthSq() > this.horizontalVelocity.lengthSq() ? 16 : 14;
    this.horizontalVelocity.x = THREE.MathUtils.damp(
      this.horizontalVelocity.x,
      targetVelocity.x,
      acceleration,
      delta,
    );
    this.horizontalVelocity.z = THREE.MathUtils.damp(
      this.horizontalVelocity.z,
      targetVelocity.z,
      acceleration,
      delta,
    );
    let dodgeStep = 0;
    if (dodging) {
      const previousProgress = this.dodgeElapsed / this.dodgeDuration;
      this.dodgeElapsed = Math.min(this.dodgeDuration, this.dodgeElapsed + delta);
      const nextProgress = this.dodgeElapsed / this.dodgeDuration;
      dodgeStep = this.dodgeDistance
        * (dodgeTravelFraction(nextProgress) - dodgeTravelFraction(previousProgress));
      direction.copy(this.dodgeDirection);
    }
    if (jumping && !dodging && this.controller.computedGrounded() && this.stamina >= 12) {
      this.verticalSpeed = 7.2;
      this.stamina -= 12;
    }
    if (!dodging) {
      if (canSprint) this.stamina = Math.max(0, this.stamina - delta * 16);
      else if (this.staminaRecoveryDelayRemaining === 0) {
        this.stamina = Math.min(this.character.attributes.stamina, this.stamina + delta * 10);
      }
    }
    this.mana = Math.min(this.character.attributes.mana, this.mana + delta * 2.4);

    const grounded = this.controller.computedGrounded();
    this.verticalSpeed -= 19.6 * delta;
    if (grounded && this.verticalSpeed < 0) this.verticalSpeed = -1;
    const desired = {
      x: dodging ? direction.x * dodgeStep : this.horizontalVelocity.x * delta,
      y: this.verticalSpeed * delta,
      z: dodging ? direction.z * dodgeStep : this.horizontalVelocity.z * delta,
    };
    this.lastDesiredMovement = { ...desired };
    this.controller.computeColliderMovement(this.collider, desired);
    const movement = this.controller.computedMovement();
    this.lastComputedMovement = { x: movement.x, y: movement.y, z: movement.z };
    this.lastComputedGrounded = this.controller.computedGrounded();
    this.lastComputedCollisions = Array.from(
      { length: this.controller.numComputedCollisions() },
      (_, index) => {
        const collision = this.controller.computedCollision(index);
        const userData = collision?.collider?.parent()?.userData;
        const label = userData && typeof userData === 'object'
          && 'label' in userData && typeof userData.label === 'string'
          ? userData.label
          : 'unlabeled collider';
        return {
          colliderHandle: collision?.collider?.handle ?? -1,
          label,
          toi: collision?.toi ?? 0,
          normal: {
            x: collision?.normal1.x ?? 0,
            y: collision?.normal1.y ?? 0,
            z: collision?.normal1.z ?? 0,
          },
        };
      },
    );
    const bodyHeight = this.capsuleHalfHeight + this.capsuleRadius;
    const nextX = position.x + movement.x;
    const nextZ = position.z + movement.z;
    const groundHeight = this.groundHeightAt(nextX, nextZ);
    this.body.setNextKinematicTranslation({
      x: nextX,
      y: Math.max(groundHeight + bodyHeight - 0.05, position.y + movement.y),
      z: nextZ,
    });
    this.model.position.set(nextX, Math.max(groundHeight, position.y + movement.y - bodyHeight), nextZ);

    this.blocking = this.blocking && this.stamina > 0;
    if (this.blocking) this.stamina = Math.max(0, this.stamina - delta * 7);
    const moving = dodging || this.horizontalVelocity.lengthSq() > 0.01;
    this.movementPoseState = this.health <= 0
      ? 'Death'
      : this.isDodging
        ? `Dodge ${this.dodgeDirectionName}`
        : this.blocking
          ? 'Block'
          : this.spellCastRemaining > 0
            ? 'Cast'
            : this.hitReactionRemaining > 0
              ? 'Hit reaction'
              : this.attackPending
                ? this.heavyAttackPending ? 'Heavy attack' : 'Attack'
              : !this.lastComputedGrounded && this.verticalSpeed < -0.5
                ? 'Falling'
                : moving
                  ? canSprint ? 'Sprint' : 'Run'
                  : 'Idle';
    if (this.visualRig instanceof GLTFCharacterRig) {
      this.visualRig.setTwoHandGripTarget(
        this.thirdPersonWeapon?.twoHandGripSupported
          ? this.thirdPersonWeapon.offHandGrip
          : null,
        this.character.race === 'Dwarf'
          && this.thirdPersonWeapon?.category === 'axe'
          ? -0.17
          : undefined,
      );
    }
    this.visualRig.update(
      this.hitStopRemaining > 0 ? delta * 0.12 : delta,
      moving ? 1 : 0,
      canSprint,
      this.attackPending,
      this.damagePending,
      this.health <= 0,
      this.blocking,
      !this.controller.computedGrounded(),
      this.attackSequence,
      this.spellCastRemaining > 0,
      this.dodgeRemaining > 0,
      this.heavyAttackPending,
      this.dodgeDirectionName,
    );
    const weapon = this.thirdPersonWeapon;
    const weaponSocket = weapon?.root.parent;
    if (this.visualRig instanceof GLTFCharacterRig
      && this.character.race === 'Dwarf'
      && weapon?.category === 'axe'
      && weapon.twoHandGripSupported
      && weaponSocket) {
      const currentDirection = weapon.gripToTip.clone()
        .applyQuaternion(weapon.root.quaternion);
      const minimumUpDot = this.attackPending || this.attackEffectRemaining > 0 ? -0.15 : 0.35;
      const direction = orientDwarfAxeTipUp(
        this.visualRig.model,
        weaponSocket,
        currentDirection,
        minimumUpDot,
      );
      weapon.root.quaternion.setFromUnitVectors(weapon.gripToTip, direction);
      this.visualRig.refreshTwoHandGrip();
    }
    this.attackPending = false;
    this.heavyAttackPending = false;
    this.damagePending = false;
    this.spellCastRemaining = Math.max(0, this.spellCastRemaining - delta);
    this.attackEffectRemaining = Math.max(0, this.attackEffectRemaining - delta);
    this.hitReactionRemaining = Math.max(0, this.hitReactionRemaining - delta);
    this.hitStopRemaining = Math.max(0, this.hitStopRemaining - delta);
    this.dodgeRemaining = Math.max(0, this.dodgeRemaining - delta);
    const activeTrail = this.attackEffectRemaining > 0;
    const firstPerson = this.cameraManager.mode === 'first-person';
    this.firstPersonWeapon.visible = firstPerson;
    this.attackTrail.visible = activeTrail && this.cameraManager.mode !== 'first-person';
    this.firstPersonAttackTrail.visible = activeTrail && firstPerson;
    const movementBlend = moving ? (canSprint ? 1 : 0.58) : 0;
    const idleBob = Math.sin(this.elapsed * (moving ? 9 : 1.8)) * (moving ? 0.012 : 0.004);
    this.firstPersonWeapon.position.set(
      0.36 + Math.cos(this.elapsed * 4.5) * movementBlend * 0.009,
      -0.34 + idleBob,
      -0.72,
    );
    this.firstPersonWeapon.rotation.set(
      -0.035 - movementBlend * 0.025,
      0.025 + Math.sin(this.elapsed * 3.2) * movementBlend * 0.018,
      0.34,
    );
    if (this.spellCastRemaining > 0) {
      const progress = 1 - this.spellCastRemaining / this.spellCastDuration;
      const castPulse = Math.sin(progress * Math.PI);
      this.firstPersonWeapon.position.y += castPulse * 0.08;
      this.firstPersonWeapon.rotation.x -= castPulse * 0.14;
      this.firstPersonWeapon.rotation.z += castPulse * 0.1;
    }
    if (activeTrail) {
      const progress = 1 - this.attackEffectRemaining / this.attackEffectDuration;
      const strikeStart = THREE.MathUtils.clamp(
        this.currentAttackTiming.hitStart / this.currentAttackTiming.duration,
        0,
        1,
      );
      const strikeEnd = THREE.MathUtils.clamp(
        this.currentAttackTiming.hitEnd / this.currentAttackTiming.duration,
        strikeStart + Number.EPSILON,
        1,
      );
      let rotationX = -0.035;
      let rotationY = 0.025 + Math.sin(this.elapsed * 3.2) * movementBlend * 0.018;
      let rotationZ = 0.34;
      let weaponX = 0.36 + Math.cos(this.elapsed * 4.5) * movementBlend * 0.009;
      let weaponY = -0.34 + idleBob;
      if (progress < strikeStart) {
        const windup = THREE.MathUtils.smoothstep(progress, 0, strikeStart);
        if (this.attackSequence === 1) {
          rotationZ = THREE.MathUtils.lerp(0.34, -0.72, windup);
          rotationX = THREE.MathUtils.lerp(-0.035, -0.42, windup);
          weaponX = THREE.MathUtils.lerp(weaponX, 0.52, windup);
        } else if (this.attackSequence === 2) {
          rotationZ = THREE.MathUtils.lerp(0.34, -0.12, windup);
          rotationX = THREE.MathUtils.lerp(-0.035, -1.15, windup);
          weaponY = THREE.MathUtils.lerp(weaponY, -0.12, windup);
        } else {
          rotationZ = THREE.MathUtils.lerp(0.34, 0.95, windup);
          rotationX = THREE.MathUtils.lerp(-0.035, -0.28, windup);
          weaponX = THREE.MathUtils.lerp(weaponX, 0.48, windup);
        }
      } else if (progress < strikeEnd) {
        const slash = THREE.MathUtils.smoothstep(progress, strikeStart, strikeEnd);
        if (this.attackSequence === 1) {
          rotationZ = THREE.MathUtils.lerp(-0.72, -1.02, slash);
          rotationX = THREE.MathUtils.lerp(-0.42, 0.38, slash);
          weaponX = THREE.MathUtils.lerp(0.52, 0.05, slash);
        } else if (this.attackSequence === 2) {
          rotationZ = THREE.MathUtils.lerp(-0.12, 0.48, slash);
          rotationX = THREE.MathUtils.lerp(-1.15, 0.82, slash);
          weaponY = THREE.MathUtils.lerp(-0.12, -0.48, slash);
        } else {
          rotationZ = THREE.MathUtils.lerp(0.95, -0.88, slash);
          rotationX = THREE.MathUtils.lerp(-0.28, 0.32, slash);
          weaponX = THREE.MathUtils.lerp(0.48, 0.12, slash);
        }
      } else {
        const recovery = THREE.MathUtils.smoothstep(progress, strikeEnd, 1);
        const strikeZ = this.attackSequence === 1 ? -1.02 : this.attackSequence === 2 ? 0.48 : -0.88;
        const strikeX = this.attackSequence === 1 ? 0.38 : this.attackSequence === 2 ? 0.82 : 0.32;
        const strikeXPos = this.attackSequence === 0 ? 0.12 : this.attackSequence === 1 ? 0.05 : 0.36;
        const strikeYPos = this.attackSequence === 2 ? -0.48 : weaponY;
        rotationZ = THREE.MathUtils.lerp(strikeZ, 0.34, recovery);
        rotationX = THREE.MathUtils.lerp(strikeX, -0.035, recovery);
        weaponX = THREE.MathUtils.lerp(strikeXPos, 0.36, recovery);
        weaponY = THREE.MathUtils.lerp(strikeYPos, -0.34 + idleBob, recovery);
      }
      this.firstPersonWeapon.position.set(weaponX, weaponY, -0.72);
      this.firstPersonWeapon.rotation.set(rotationX, rotationY, rotationZ);
      this.attackTrailMaterial.opacity = (1 - progress) * 0.84;
      this.attackTrail.rotation.z = -1.08 + progress * 2.16;
      this.firstPersonAttackTrail.rotation.z = -1.08 + progress * 2.16;
      this.attackTrail.scale.setScalar(0.82 + progress * 0.48);
      this.firstPersonAttackTrail.scale.setScalar(0.82 + progress * 0.48);
    }
    const dwarfHeight = PLAYER_CHARACTER_ASSETS.Dwarf?.targetHeight ?? 1.4;
    const raceCameraHeight = {
      Human: { eye: 1.76, target: 1.05, thirdPersonHeight: 2.45 },
      Elf: { eye: 1.9, target: 1.15, thirdPersonHeight: 2.45 },
      Dwarf: {
        eye: dwarfHeight * 0.99,
        target: dwarfHeight * 0.5,
        thirdPersonHeight: dwarfHeight * 1.1,
      },
    }[this.character.race];
    const faceCamera = !movingInput && (!this.facingInitialized || Math.abs(look.x) > 0.001);
    this.cameraManager.update(
      this.model,
      look.x,
      look.y,
      delta,
      0.003,
      raceCameraHeight.eye,
      raceCameraHeight.target,
      faceCamera,
      raceCameraHeight.thirdPersonHeight,
    );
    this.facingInitialized = true;
    if (!dodging && movingInput && direction.lengthSq() > 0.01) {
      const desiredYaw = Math.atan2(direction.x, direction.z);
      const yawDelta = Math.atan2(
        Math.sin(desiredYaw - this.model.rotation.y),
        Math.cos(desiredYaw - this.model.rotation.y),
      );
      this.model.rotation.y += yawDelta * (1 - Math.exp(-10 * delta));
    }
  }

  capturePostPhysics(delta: number): void {
    const translation = this.body.translation();
    const velocity = this.body.linvel();
    this.rapierLinearVelocity.set(velocity.x, velocity.y, velocity.z);
    if (delta > 0) {
      this.observedLinearVelocity.set(
        (translation.x - this.lastPhysicsPosition.x) / delta,
        (translation.y - this.lastPhysicsPosition.y) / delta,
        (translation.z - this.lastPhysicsPosition.z) / delta,
      );
    } else {
      this.observedLinearVelocity.set(0, 0, 0);
    }
    this.lastPhysicsPosition.set(translation.x, translation.y, translation.z);
  }

  get movementDiagnostics() {
    const translation = this.body.translation();
    const rigidBodyVelocity = this.body.linvel();
    this.rapierLinearVelocity.set(
      rigidBodyVelocity.x,
      rigidBodyVelocity.y,
      rigidBodyVelocity.z,
    );
    const overlappingColliders: Array<{ handle: number; label: string; position: THREE.Vector3 }> = [];
    this.physics.queryPipeline.intersectionsWithShape(
      this.physics.bodies,
      this.physics.colliders,
      translation,
      this.body.rotation(),
      new RAPIER.Capsule(this.capsuleHalfHeight, this.capsuleRadius),
      (handle) => {
        const collider = this.physics.colliders.get(handle);
        const userData = collider?.parent()?.userData;
        const label = userData && typeof userData === 'object'
          && 'label' in userData && typeof userData.label === 'string'
          ? userData.label
          : 'unlabeled collider';
        const position = collider?.translation();
        overlappingColliders.push({
          handle,
          label,
          position: new THREE.Vector3(position?.x ?? 0, position?.y ?? 0, position?.z ?? 0),
        });
        return overlappingColliders.length < 8;
      },
      undefined,
      undefined,
      this.collider.handle,
    );
    return {
      modelPosition: this.model.position.clone(),
      bodyPosition: new THREE.Vector3(translation.x, translation.y, translation.z),
      rapierLinearVelocity: this.rapierLinearVelocity.clone(),
      observedLinearVelocity: this.observedLinearVelocity.clone(),
      input: { ...this.lastMoveInput },
      desiredMovement: { ...this.lastDesiredMovement },
      computedMovement: { ...this.lastComputedMovement },
      grounded: this.lastComputedGrounded,
      colliderEnabled: this.collider.isEnabled(),
      bodyEnabled: this.body.isEnabled(),
      bodyType: this.body.bodyType(),
      bodySleeping: this.body.isSleeping(),
      movementEnabled: this.health > 0
        && this.body.isEnabled()
        && this.collider.isEnabled()
        && this.movementMultiplier > 0,
      movementMultiplier: this.movementMultiplier,
      poseState: this.movementPoseState,
      collisions: this.lastComputedCollisions.map((collision) => ({ ...collision, normal: { ...collision.normal } })),
      overlaps: overlappingColliders,
      verticalSpeed: this.verticalSpeed,
    };
  }

  attackAnimation(
    sequence = 0,
    type: 'light' | 'heavy' = 'light',
    playbackSpeed = 1,
  ): AttackAnimationTiming {
    this.attackSequence = sequence % 3;
    this.attackPending = true;
    this.heavyAttackPending = type === 'heavy';
    const speed = THREE.MathUtils.clamp(playbackSpeed, 0.5, 1.5);
    if (this.visualRig instanceof GLTFCharacterRig) this.visualRig.setAttackPlaybackSpeed(speed);
    const sourceTiming = this.attackTimings?.[type]?.[this.attackSequence];
    const timing = sourceTiming ? {
      ...sourceTiming,
      duration: sourceTiming.duration / speed,
      hitStart: sourceTiming.hitStart / speed,
      hitEnd: sourceTiming.hitEnd / speed,
    } : undefined;
    this.attackEffectDuration = timing?.duration ?? 0.42 / speed;
    this.currentAttackTiming = timing ?? {
      duration: this.attackEffectDuration,
      hitStart: this.attackEffectDuration * 0.44,
      hitEnd: this.attackEffectDuration * 0.44 + 0.04,
      damageMultiplier: type === 'heavy' ? 1.5 : 1,
    };
    this.attackEffectRemaining = this.attackEffectDuration;
    this.attackTrailMaterial.color.setHex([0xffd66b, 0xff9d55, 0x9fe8ff][this.attackSequence]);
    this.attackTrail.scale.setScalar(1);
    this.firstPersonAttackTrail.scale.setScalar(1);
    this.attackTrail.rotation.z = -1.08;
    this.firstPersonAttackTrail.rotation.z = -1.08;
    this.attackTrail.visible = this.cameraManager.mode !== 'first-person';
    this.firstPersonAttackTrail.visible = this.cameraManager.mode === 'first-person';
    return this.currentAttackTiming;
  }

  get supportsHeavyAttack(): boolean {
    return (this.attackTimings?.heavy?.length ?? 0) > 0;
  }

  get supportsWeaponSweep(): boolean {
    return this.visualRig instanceof GLTFCharacterRig && this.visualRig.supportsWeaponSweep;
  }

  get canStartAttack(): boolean {
    return this.health > 0
      && !this.blocking
      && this.dodgeRemaining <= 0
      && this.spellCastRemaining <= 0
      && this.hitReactionRemaining <= 0;
  }

  get isHitReacting(): boolean {
    return this.hitReactionRemaining > 0;
  }

  consumeBlockImpact(): boolean {
    if (!this.blocking || this.stamina <= 0) return false;
    this.stamina = Math.max(0, this.stamina - 10);
    if (this.stamina === 0) this.blocking = false;
    return true;
  }

  takeDamage(
    amount: number,
    blocked = this.blocking,
    sourcePosition?: THREE.Vector3,
    heavy = false,
  ): void {
    const mitigation = Math.max(0, this.character.attributes.defense * 0.018);
    const damage = Math.max(1, amount * (blocked ? 0.3 : 1) * (1 - mitigation));
    this.health = Math.max(0, this.health - damage);
    this.damagePending = !blocked;
    this.cameraManager.triggerCombatImpact(heavy && !blocked);
    if (!blocked) {
      const sourceDirection = sourcePosition
        ? sourcePosition.clone().sub(this.model.position).setY(0).applyAxisAngle(
          new THREE.Vector3(0, 1, 0),
          -this.model.rotation.y,
        ).normalize()
        : new THREE.Vector3(0, 0, 1);
      if (sourceDirection.lengthSq() < 0.001) sourceDirection.set(0, 0, 1);
      const reaction = calculateHitReactionPose(sourceDirection, heavy);
      this.hitReactionRemaining = reaction.duration;
      this.hitStopRemaining = heavy ? 0.045 : 0;
      if (this.visualRig instanceof GLTFCharacterRig) {
        this.visualRig.triggerHitReaction(reaction.pitch, reaction.roll, heavy);
      } else {
        this.hitReactionRemaining = Math.min(
          reaction.duration,
          PLAYER_CHARACTER_ASSETS[this.character.race]?.hitReactionDuration ?? reaction.duration,
        );
      }
    } else {
      this.hitReactionRemaining = 0;
    }
  }

  restore(position = new THREE.Vector3(0, 0, 13)): void {
    this.health = this.character.attributes.health;
    this.stamina = this.character.attributes.stamina;
    this.mana = this.character.attributes.mana;
    this.teleport(position);
    this.model.rotation.z = 0;
    this.attackEffectRemaining = 0;
    this.hitReactionRemaining = 0;
    this.hitStopRemaining = 0;
    this.attackTrail.visible = false;
    this.firstPersonAttackTrail.visible = false;
  }

  teleport(position: THREE.Vector3): void {
    this.model.rotation.z = 0;
    this.cancelSpellCast();
    this.dodgeRemaining = 0;
    this.dodgeCooldownRemaining = 0;
    this.staminaRecoveryDelayRemaining = 0;
    this.dodgeDirectionName = null;
    const bodyHeight = this.capsuleHalfHeight + this.capsuleRadius;
    const groundHeight = this.groundHeightAt(position.x, position.z);
    this.body.setTranslation({
      x: position.x,
      y: groundHeight + bodyHeight,
      z: position.z,
    }, true);
    this.model.position.set(position.x, groundHeight, position.z);
    this.verticalSpeed = 0;
    this.blocking = false;
  }

  get attributes(): Attributes {
    return this.character.attributes;
  }

  dispose(): void {
    this.disposed = true;
    this.weaponLoadSequence++;
    this.clearEquippedWeaponModels();
    this.camera.remove(this.firstPersonAttackTrail);
    this.camera.remove(this.firstPersonWeapon);
    this.attackTrail.removeFromParent();
    disposeActorModel(this.firstPersonWeapon);
    disposeActorModel(this.attackTrail);
    this.physics.removeRigidBody(this.body);
    this.physics.removeCharacterController(this.controller);
    this.model.remove(this.visualRig.model);
    if (this.visualRig.dispose) this.visualRig.dispose();
    else disposeActorModel(this.visualRig.model);
  }
}
