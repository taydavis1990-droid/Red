import * as THREE from 'three';

type BoneRotation = readonly [number, number, number];
type Pose = Partial<Record<string, BoneRotation>>;

interface AttackDefinition {
  name: string;
  duration: number;
  poseScale?: number;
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
      Hips: [0, 0.14, 0],
      Spine: [0, 0.18, -0.02],
      Spine01: [0, 0.12, -0.02],
      Spine02: [0, 0.08, 0],
      RightShoulder: [-0.3, 0, -0.2],
      RightArm: [-0.65, 0, -0.12],
      RightForeArm: [-0.32, 0, 0.1],
    },
    strike: {
      Hips: [0, -0.12, 0],
      Spine: [0, -0.24, 0.04],
      Spine01: [0, -0.16, 0.02],
      Spine02: [0, -0.1, 0],
      RightShoulder: [0.42, 0, 0.18],
      RightArm: [0.86, 0, 0.2],
      RightForeArm: [0.7, 0, -0.15],
    },
    followThrough: {
      Hips: [0, -0.04, 0],
      Spine: [0, -0.04, 0],
      Spine01: [0, -0.03, 0],
      RightShoulder: [0.1, 0, 0.06],
      RightArm: [0.24, 0, 0.04],
      RightForeArm: [0.18, 0, 0],
    },
  },
  {
    name: 'DwarfSwordLightB',
    duration: 0.74,
    strikeProgress: 0.36,
    windup: {
      Hips: [0, -0.15, 0],
      Spine: [0, -0.18, 0.02],
      Spine01: [0, -0.12, 0.02],
      Spine02: [0, -0.08, 0],
      RightShoulder: [-0.2, 0.15, -0.28],
      RightArm: [-0.52, 0.15, -0.22],
      RightForeArm: [-0.25, 0, 0.16],
    },
    strike: {
      Hips: [0, 0.13, 0],
      Spine: [0, 0.24, -0.04],
      Spine01: [0, 0.16, -0.02],
      Spine02: [0, 0.1, 0],
      RightShoulder: [0.5, -0.12, 0.22],
      RightArm: [0.92, -0.12, 0.3],
      RightForeArm: [0.74, 0, -0.2],
    },
    followThrough: {
      Hips: [0, 0.04, 0],
      Spine: [0, 0.04, 0],
      Spine01: [0, 0.03, 0],
      RightShoulder: [0.12, 0, 0.08],
      RightArm: [0.28, 0, 0.08],
      RightForeArm: [0.2, 0, 0],
    },
  },
  {
    name: 'DwarfSwordLightC',
    duration: 0.78,
    strikeProgress: 0.37,
    windup: {
      Hips: [0, 0.16, 0],
      Spine: [0, 0.2, -0.02],
      Spine01: [0, 0.14, -0.02],
      Spine02: [0, 0.08, 0],
      RightShoulder: [-0.35, -0.12, -0.16],
      RightArm: [-0.68, -0.12, -0.08],
      RightForeArm: [-0.4, 0, 0.08],
    },
    strike: {
      Hips: [0, -0.14, 0],
      Spine: [0, -0.26, 0.04],
      Spine01: [0, -0.18, 0.02],
      Spine02: [0, -0.1, 0],
      RightShoulder: [0.58, 0.12, 0.14],
      RightArm: [1.02, 0.12, 0.16],
      RightForeArm: [0.86, 0, -0.1],
    },
    followThrough: {
      Hips: [0, -0.04, 0],
      Spine: [0, -0.04, 0],
      Spine01: [0, -0.03, 0],
      RightShoulder: [0.14, 0, 0.04],
      RightArm: [0.34, 0, 0.04],
      RightForeArm: [0.24, 0, 0],
    },
  },
];

const HEAVY_ATTACKS: readonly AttackDefinition[] = [
  {
    name: 'DwarfSwordHeavyA',
    duration: 0.92,
    poseScale: 0.98,
    strikeProgress: 0.44,
    windup: {
      Hips: [0, 0.18, 0],
      Spine: [-0.12, 0.22, -0.03],
      Spine01: [-0.08, 0.16, -0.02],
      Spine02: [-0.04, 0.1, 0],
      RightShoulder: [-0.55, 0, -0.3],
      RightArm: [-0.95, 0, -0.2],
      RightForeArm: [-0.58, 0, 0.14],
    },
    strike: {
      Hips: [0, -0.16, 0],
      Spine: [0.18, -0.28, 0.04],
      Spine01: [0.12, -0.2, 0.02],
      Spine02: [0.06, -0.12, 0],
      RightShoulder: [0.72, 0, 0.24],
      RightArm: [1.2, 0, 0.28],
      RightForeArm: [0.98, 0, -0.2],
    },
    followThrough: {
      Hips: [0, -0.05, 0],
      Spine: [0.05, -0.05, 0],
      Spine01: [0.03, -0.04, 0],
      RightShoulder: [0.18, 0, 0.08],
      RightArm: [0.4, 0, 0.08],
      RightForeArm: [0.3, 0, 0],
    },
  },
  {
    name: 'DwarfSwordHeavyB',
    duration: 0.95,
    poseScale: 0.98,
    strikeProgress: 0.45,
    windup: {
      Hips: [0, -0.2, 0],
      Spine: [-0.12, -0.24, 0.03],
      Spine01: [-0.08, -0.17, 0.02],
      Spine02: [-0.04, -0.1, 0],
      RightShoulder: [-0.48, 0.18, -0.34],
      RightArm: [-0.88, 0.18, -0.24],
      RightForeArm: [-0.52, 0, 0.2],
    },
    strike: {
      Hips: [0, 0.17, 0],
      Spine: [0.18, 0.3, -0.04],
      Spine01: [0.12, 0.21, -0.02],
      Spine02: [0.06, 0.12, 0],
      RightShoulder: [0.78, -0.14, 0.3],
      RightArm: [1.26, -0.14, 0.34],
      RightForeArm: [1.02, 0, -0.24],
    },
    followThrough: {
      Hips: [0, 0.05, 0],
      Spine: [0.05, 0.05, 0],
      Spine01: [0.03, 0.04, 0],
      RightShoulder: [0.2, 0, 0.1],
      RightArm: [0.44, 0, 0.1],
      RightForeArm: [0.32, 0, 0],
    },
  },
  {
    name: 'DwarfSwordHeavyC',
    duration: 0.98,
    poseScale: 0.98,
    strikeProgress: 0.46,
    windup: {
      Hips: [0, 0.22, 0],
      Spine: [-0.14, 0.26, -0.03],
      Spine01: [-0.1, 0.18, -0.02],
      Spine02: [-0.05, 0.1, 0],
      RightShoulder: [-0.62, -0.14, -0.25],
      RightArm: [-1.02, -0.14, -0.18],
      RightForeArm: [-0.64, 0, 0.12],
    },
    strike: {
      Hips: [0, -0.18, 0],
      Spine: [0.22, -0.32, 0.04],
      Spine01: [0.14, -0.22, 0.02],
      Spine02: [0.07, -0.13, 0],
      RightShoulder: [0.86, 0.16, 0.2],
      RightArm: [1.34, 0.16, 0.24],
      RightForeArm: [1.08, 0, -0.18],
    },
    followThrough: {
      Hips: [0, -0.06, 0],
      Spine: [0.06, -0.06, 0],
      Spine01: [0.04, -0.04, 0],
      RightShoulder: [0.22, 0, 0.08],
      RightArm: [0.48, 0, 0.08],
      RightForeArm: [0.34, 0, 0],
    },
  },
];

function createAttackClip(definition: AttackDefinition, bones: Map<string, THREE.Bone>): THREE.AnimationClip {
  const keyframes: Array<{ time: number; pose: Pose }> = [
    { time: 0, pose: {} },
    { time: definition.duration * 0.24, pose: definition.windup },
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
