import * as THREE from 'three';

type BoneRotation = readonly [number, number, number];
type Pose = Partial<Record<string, BoneRotation>>;

interface AttackDefinition {
  name: string;
  duration: number;
  poseScale?: number;
  windupProgress?: number;
  strikeProgress?: number;
  windup: Pose;
  strike: Pose;
  followThrough: Pose;
}

const ATTACK_BONES = [
  'Hips',
  'Spine',
  'Spine01',
  'Spine02',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
] as const;

const LIGHT_ATTACKS: readonly AttackDefinition[] = [
  {
    name: 'DwarfSwordLightA',
    duration: 0.72,
    strikeProgress: 0.35,
    windup: {
      Hips: [0, 0, 0.08],
      Spine: [0, 0, 0.1],
      Spine01: [0, 0, 0.07],
      Spine02: [0, 0, 0.04],
      RightShoulder: [0.9, 0, -0.2],
      RightArm: [1.25, 0, 0.95],
      RightForeArm: [0.6, 0, 0.35],
    },
    strike: {
      Hips: [0, 0, -0.08],
      Spine: [0, 0, -0.14],
      Spine01: [0, 0, -0.1],
      Spine02: [0, 0, -0.06],
      RightShoulder: [0.5, 0, 0.18],
      RightArm: [0.7, 0, -1.2],
      RightForeArm: [0.6, 0, -0.45],
    },
    followThrough: {
      Hips: [0, 0, -0.03],
      Spine: [0, 0, -0.04],
      Spine01: [0, 0, -0.03],
      RightShoulder: [0.05, 0, 0.04],
      RightArm: [0.12, 0, 0.08],
      RightForeArm: [0.1, 0, 0.05],
    },
  },
  {
    name: 'DwarfSwordLightB',
    duration: 0.74,
    strikeProgress: 0.3,
    windup: {
      Hips: [0, 0, 0.08],
      Spine: [0, 0, 0.1],
      Spine01: [0, 0, 0.07],
      Spine02: [0, 0, 0.04],
      RightShoulder: [0.82, 0, -0.18],
      RightArm: [1.2, 0, 1.15],
      RightForeArm: [0.55, 0, 0.4],
    },
    strike: {
      Hips: [0, 0, -0.08],
      Spine: [0, 0, -0.14],
      Spine01: [0, 0, -0.1],
      Spine02: [0, 0, -0.06],
      RightShoulder: [0.5, 0, 0.18],
      RightArm: [0.75, 0, -1.55],
      RightForeArm: [0.6, 0, -0.6],
    },
    followThrough: {
      Hips: [0, 0, -0.03],
      Spine: [0, 0, -0.04],
      Spine01: [0, 0, -0.03],
      RightShoulder: [0.06, 0, 0.04],
      RightArm: [0.14, 0, 0.08],
      RightForeArm: [0.1, 0, 0.05],
    },
  },
  {
    name: 'DwarfSwordLightC',
    duration: 0.78,
    strikeProgress: 0.25,
    windup: {
      Hips: [0, 0, 0.1],
      Spine: [0, 0, 0.12],
      Spine01: [0, 0, 0.08],
      Spine02: [0, 0, 0.05],
      RightShoulder: [1, 0, -0.2],
      RightArm: [1.4, 0, 1],
      RightForeArm: [0.7, 0, 0.4],
    },
    strike: {
      Hips: [0, 0, -0.1],
      Spine: [0, 0, -0.16],
      Spine01: [0, 0, -0.12],
      Spine02: [0, 0, -0.07],
      RightShoulder: [0.55, 0, 0.2],
      RightArm: [0.8, 0, -1.65],
      RightForeArm: [0.65, 0, -0.7],
    },
    followThrough: {
      Hips: [0, 0, -0.04],
      Spine: [0, 0, -0.05],
      Spine01: [0, 0, -0.03],
      RightShoulder: [0.08, 0, 0.04],
      RightArm: [0.18, 0, 0.08],
      RightForeArm: [0.12, 0, 0.05],
    },
  },
];

const HEAVY_ATTACKS: readonly AttackDefinition[] = [
  {
    name: 'DwarfSwordHeavyA',
    duration: 0.92,
    poseScale: 0.98,
    windupProgress: 0.18,
    strikeProgress: 0.44,
    windup: {
      Hips: [0, 0, 0.04],
      Spine: [0, 0, 0.06],
      Spine01: [0, 0, 0.04],
      Spine02: [0, 0, 0.02],
      RightShoulder: [1.85, 0, -0.12],
      RightArm: [2.25, 0, 0.6],
      RightForeArm: [1.35, 0, 0.25],
    },
    strike: {
      Hips: [0, 0, -0.1],
      Spine: [0, 0, -0.16],
      Spine01: [0, 0, -0.12],
      Spine02: [0, 0, -0.06],
      RightShoulder: [1, 0, 0.2],
      RightArm: [1.2, 0, -1.35],
      RightForeArm: [1, 0, -0.5],
    },
    followThrough: {
      Hips: [0, 0, -0.04],
      Spine: [0, 0, -0.05],
      Spine01: [0, 0, -0.03],
      RightShoulder: [-0.08, 0, 0.08],
      RightArm: [-0.18, 0, 0.12],
      RightForeArm: [-0.1, 0, 0.08],
    },
  },
  {
    name: 'DwarfSwordHeavyB',
    duration: 0.95,
    poseScale: 0.98,
    windupProgress: 0.18,
    strikeProgress: 0.45,
    windup: {
      Hips: [0, 0, 0.04],
      Spine: [0, 0, 0.06],
      Spine01: [0, 0, 0.04],
      Spine02: [0, 0, 0.02],
      RightShoulder: [1.6, 0, -0.12],
      RightArm: [2, 0, -1.4],
      RightForeArm: [1.1, 0, -0.7],
    },
    strike: {
      Hips: [0, 0, -0.1],
      Spine: [0, 0, -0.16],
      Spine01: [0, 0, -0.12],
      Spine02: [0, 0, -0.06],
      RightShoulder: [1, 0, 0.2],
      RightArm: [1.2, 0, -1.35],
      RightForeArm: [1, 0, -0.5],
    },
    followThrough: {
      Hips: [0, 0, -0.04],
      Spine: [0, 0, -0.05],
      Spine01: [0, 0, -0.03],
      RightShoulder: [-0.08, 0, -0.08],
      RightArm: [-0.18, 0, -0.12],
      RightForeArm: [-0.1, 0, -0.08],
    },
  },
  {
    name: 'DwarfSwordHeavyC',
    duration: 0.98,
    poseScale: 0.98,
    windupProgress: 0.18,
    strikeProgress: 0.46,
    windup: {
      Hips: [0, 0, 0.05],
      Spine: [0, 0, 0.07],
      Spine01: [0, 0, 0.05],
      Spine02: [0, 0, 0.03],
      RightShoulder: [1.7, 0, -0.16],
      RightArm: [2.1, 0, 0.7],
      RightForeArm: [1.2, 0, 0.3],
    },
    strike: {
      Hips: [0, 0, -0.12],
      Spine: [0, 0, -0.18],
      Spine01: [0, 0, -0.13],
      Spine02: [0, 0, -0.07],
      RightShoulder: [1.05, 0, 0.22],
      RightArm: [1.25, 0, -1.4],
      RightForeArm: [1.05, 0, -0.55],
    },
    followThrough: {
      Hips: [0, 0, -0.05],
      Spine: [0, 0, -0.06],
      Spine01: [0, 0, -0.04],
      RightShoulder: [-0.1, 0, 0.1],
      RightArm: [-0.22, 0, 0.14],
      RightForeArm: [-0.12, 0, 0.08],
    },
  },
];

function createAttackClip(definition: AttackDefinition, bones: Map<string, THREE.Bone>): THREE.AnimationClip {
  const keyframes: Array<{ time: number; pose: Pose }> = [
    { time: 0, pose: {} },
    { time: definition.duration * (definition.windupProgress ?? 0.24), pose: definition.windup },
    { time: definition.duration * (definition.strikeProgress ?? 0.43), pose: definition.strike },
    { time: definition.duration * 0.7, pose: definition.followThrough },
    { time: definition.duration, pose: {} },
  ];
  const tracks = ATTACK_BONES.map((name) => {
    const bone = bones.get(name);
    if (!bone) throw new Error(`The Dwarf combat animation bone "${name}" is missing.`);
    const values = keyframes.flatMap(({ pose }) => {
      const scale = definition.poseScale ?? 1;
      const [x, y, z] = pose[name] ?? [0, 0, 0];
      const rotation: BoneRotation = [x * scale, y * scale, z * scale];
      const offset = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(rotation[0], rotation[1], rotation[2], 'XYZ'),
      );
      return bone.quaternion.clone().multiply(offset).toArray();
    });
    return new THREE.QuaternionKeyframeTrack(
      `${name}.quaternion`,
      keyframes.map(({ time }) => time),
      values,
    );
  });
  return new THREE.AnimationClip(definition.name, definition.duration, tracks);
}

export function createDwarfCombatAnimations(scene: THREE.Object3D): THREE.AnimationClip[] {
  const bones = new Map<string, THREE.Bone>();
  scene.traverse((object) => {
    if (object instanceof THREE.Bone) bones.set(object.name, object);
  });
  return [...LIGHT_ATTACKS, ...HEAVY_ATTACKS].map((definition) => createAttackClip(definition, bones));
}
