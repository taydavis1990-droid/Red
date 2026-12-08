import type { Race } from '../core/types';
import type { RiggedCharacterAssetConfig } from './GLTFCharacterRig';
import elfModelPath from '../../elf-rigged.glb?url';

export const PATCH_ANIMATED_KNIGHT: RiggedCharacterAssetConfig = {
  path: 'assets/characters/patch-knight/animatedKnightInPlateArmour.glb',
  targetHeight: 1.85,
  walkSpeed: 1.1,
  runSpeed: 2.9,
  animationLibraryPath: 'assets/animations/quaternius/knight-combat-clips.json',
  hitReactionDuration: 0.833,
  fallbackAnimations: {
    idle: 'Idle',
    walk: 'Walk',
    run: 'Run',
    attack: 'Attack',
    hit: 'Hit',
    jump: 'Jump',
  },
  attackTimings: {
    light: [
      { duration: 0.367, hitStart: 0.07, hitEnd: 0.28, damageMultiplier: 1 },
      { duration: 0.433, hitStart: 0.29, hitEnd: 0.35, damageMultiplier: 1.05 },
      { duration: 0.867, hitStart: 0.43, hitEnd: 0.48, damageMultiplier: 1.15 },
    ],
    heavy: [
      { duration: 0.733, hitStart: 0.37, hitEnd: 0.52, damageMultiplier: 1.55 },
      { duration: 0.5, hitStart: 0.37, hitEnd: 0.42, damageMultiplier: 1.65 },
      { duration: 0.7, hitStart: 0.47, hitEnd: 0.57, damageMultiplier: 1.8 },
    ],
  },
  attackBoneNames: [
    'spine1',
    'spine2',
    'chest',
    'clavicle_R',
    'upperarm_R',
    'forearm_R',
    'hand_R',
    'clavicle_L',
    'upperarm_L',
    'forearm_L',
    'hand_L',
  ],
  twoHandGripBoneNames: ['upperarm_L', 'forearm_L', 'hand_L'],
  rotationY: 0,
  rootBoneName: 'pelvis',
  inPlaceRootMotionClips: ['Jump'],
  weaponSocketName: 'hand_R',
  animations: {
    idle: 'Idle_Loop',
    walk: 'Walk_Loop',
    run: 'Jog_Fwd_Loop',
    sprint: 'Sprint_Loop',
    dodgeForward: 'Roll',
    dodgeLeft: 'Dodge_Left',
    dodgeRight: 'Dodge_Right',
    attack: ['Sword_Light_A', 'Sword_Light_B', 'Sword_Light_C'],
    heavyAttack: ['Sword_Heavy_A', 'Sword_Heavy_B', 'Sword_Heavy_C'],
    hit: 'Hit_Knockback',
    death: 'Death01',
    block: 'Sword_Block',
    jump: 'Jump',
  },
  review: {
    name: 'Animated Knight in Plate Armour',
    author: 'Patch',
    sourceUrl: 'https://github.com/patch-gg/anymove',
    license: 'CC0-1.0',
    fileSizeBytes: 9_711_192,
    faceCount: 59_281,
    maxTextureSize: 4096,
    externalResourceCount: 0,
    skeletonBoneCount: 22,
    animationClips: [
      'Idle',
      'Walk',
      'Walk_Root',
      'Run',
      'Run_Root',
      'Attack',
      'Hit',
      'Jump',
      'Kick',
    ],
  },
};

export const GRAB3D_DWARF: RiggedCharacterAssetConfig = {
  path: 'assets/characters/races/dwarf-rigged-75k.glb',
  targetHeight: 1.4,
  runSpeed: 2.5,
  proceduralFallback: false,
  walkWhenMoving: true,
  rootBoneName: 'Hips',
  inPlaceRootMotionClips: ['walk', 'run'],
  attackTimings: {
    light: [
      { duration: 0.72, hitStart: 0.2, hitEnd: 0.28, damageMultiplier: 1 },
      { duration: 0.74, hitStart: 0.21, hitEnd: 0.29, damageMultiplier: 1.05 },
      { duration: 0.78, hitStart: 0.22, hitEnd: 0.3, damageMultiplier: 1.15 },
    ],
    heavy: [
      { duration: 0.92, hitStart: 0.37, hitEnd: 0.46, damageMultiplier: 1.55 },
      { duration: 0.95, hitStart: 0.38, hitEnd: 0.47, damageMultiplier: 1.65 },
      { duration: 0.98, hitStart: 0.39, hitEnd: 0.48, damageMultiplier: 1.8 },
    ],
  },
  attackBoneNames: [
    'Hips',
    'Spine',
    'Spine01',
    'Spine02',
    'RightShoulder',
    'RightArm',
    'RightForeArm',
    'RightHand',
  ],
  twoHandGripBoneNames: ['LeftArm', 'LeftForeArm', 'LeftHand'],
  animations: {
    walk: 'walk',
    run: 'run',
    sprint: 'run',
    attack: ['DwarfSwordLightA', 'DwarfSwordLightB', 'DwarfSwordLightC'],
    heavyAttack: ['DwarfSwordHeavyA', 'DwarfSwordHeavyB', 'DwarfSwordHeavyC'],
  },
  weaponSocketName: 'RightHand',
  review: {
    name: 'Grab3D Dwarf (optimized runtime derivative)',
    author: 'Grab3D',
    sourceUrl: 'https://grab3d.com/models/characters/dwarf/',
    license: 'CC0-1.0',
    fileSizeBytes: 5_956_536,
    faceCount: 75_000,
    maxTextureSize: 2048,
    externalResourceCount: 0,
    skeletonBoneCount: 24,
    animationClips: ['run', 'walk'],
  },
};

export const PLAYER_CHARACTER_ASSETS: Partial<Record<Race, RiggedCharacterAssetConfig>> = {
  Human: PATCH_ANIMATED_KNIGHT,
  Dwarf: GRAB3D_DWARF,
};

export interface ElfMageAssetConfig {
  path: string;
  targetHeight: number;
}

export const PLAYER_ELF_MAGE_ASSETS: Partial<Record<Race, ElfMageAssetConfig>> = {
  Elf: {
    path: elfModelPath,
    targetHeight: 1.72,
  },
};