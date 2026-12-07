import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.self = globalThis;
globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close() {} });

const [{ GLTFLoader }, THREE, { retargetClip }] = await Promise.all([
  import('three/addons/loaders/GLTFLoader.js'),
  import('three'),
  import('three/addons/utils/SkeletonUtils.js'),
]);

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [ual1Path, ual2Path] = process.argv.slice(2);
if (!ual1Path || !ual2Path) {
  throw new Error('Usage: node scripts/build-knight-combat-clips.mjs <UAL1.glb> <UAL2.glb>');
}

async function loadGlb(path) {
  const bytes = await readFile(path);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return new Promise((resolvePromise, reject) => {
    new GLTFLoader().parse(buffer, '', resolvePromise, reject);
  });
}

function firstSkinnedMesh(scene, label) {
  let result;
  scene.traverse((object) => {
    if (!result && object.isSkinnedMesh) result = object;
  });
  if (!result) throw new Error(`${label} has no skinned mesh.`);
  return result;
}

function mapRetargetedTrack(track) {
  const match = track.name.match(/^\.bones\[([^\]]+)\]\.(position|quaternion|scale)$/);
  if (!match) throw new Error(`Unexpected retargeted track path "${track.name}".`);
  const result = track.clone();
  result.name = `${match[1]}.${match[2]}`;
  return result;
}

const knight = await loadGlb(resolve(projectRoot, 'public/assets/characters/patch-knight/animatedKnightInPlateArmour.glb'));
const ual1 = await loadGlb(resolve(ual1Path));
const ual2 = await loadGlb(resolve(ual2Path));
const targetMesh = firstSkinnedMesh(knight.scene, 'The Patch Knight');
const sourceMeshes = {
  UAL1: firstSkinnedMesh(ual1.scene, 'UAL1'),
  UAL2: firstSkinnedMesh(ual2.scene, 'UAL2'),
};
const targetNames = new Set(targetMesh.skeleton.bones.map((bone) => bone.name));
const aliases = {
  pelvis: ['pelvis'],
  spine1: ['spine_01', 'spine1'],
  spine2: ['spine_02', 'spine2'],
  chest: ['spine_03', 'chest'],
  neck: ['neck_01', 'neck'],
  head: ['head'],
  clavicle_R: ['clavicle_r'],
  upperarm_R: ['upperarm_r'],
  forearm_R: ['lowerarm_r', 'forearm_r'],
  hand_R: ['hand_r'],
  clavicle_L: ['clavicle_l'],
  upperarm_L: ['upperarm_l'],
  forearm_L: ['lowerarm_l', 'forearm_l'],
  hand_L: ['hand_l'],
  thigh_R: ['thigh_r'],
  shin_R: ['calf_r', 'shin_r'],
  foot_R: ['foot_r'],
  toe_R: ['ball_r', 'toe_r'],
  thigh_L: ['thigh_l'],
  shin_L: ['calf_l', 'shin_l'],
  foot_L: ['foot_l'],
  toe_L: ['ball_l', 'toe_l'],
};
const requiredBones = ['pelvis', 'spine1', 'spine2', 'chest', 'upperarm_R', 'forearm_R', 'hand_R', 'thigh_L', 'thigh_R'];
for (const name of requiredBones) {
  if (!targetNames.has(name)) throw new Error(`The target Knight rig is missing required bone "${name}".`);
}

const clipSources = [
  ['UAL1', 'Idle_Loop'],
  ['UAL1', 'Walk_Loop'],
  ['UAL1', 'Jog_Fwd_Loop'],
  ['UAL1', 'Sprint_Loop'],
  ['UAL1', 'Dodge_Left'],
  ['UAL1', 'Dodge_Right'],
  ['UAL1', 'Roll'],
  ['UAL1', 'Death01'],
  ['UAL2', 'Hit_Knockback'],
  ['UAL2', 'Sword_Block'],
  ['UAL2', 'Sword_Light_A'],
  ['UAL2', 'Sword_Light_B'],
  ['UAL2', 'Sword_Light_C'],
  ['UAL2', 'Sword_Heavy_A'],
  ['UAL2', 'Sword_Heavy_B'],
  ['UAL2', 'Sword_Heavy_C'],
];

const outputClips = [];
for (const [sourceLibrary, clipName] of clipSources) {
  const sourceMesh = sourceMeshes[sourceLibrary];
  const sourceClip = (sourceLibrary === 'UAL1' ? ual1.animations : ual2.animations)
    .find((clip) => clip.name === clipName);
  if (!sourceClip) throw new Error(`${sourceLibrary} does not contain the reviewed clip "${clipName}".`);

  sourceMesh.skeleton.pose();
  sourceMesh.updateMatrixWorld(true);
  targetMesh.skeleton.pose();
  targetMesh.updateMatrixWorld(true);
  const sourceNames = new Map(
    sourceMesh.skeleton.bones.map((bone) => [
      bone.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
      bone.name,
    ]),
  );
  const names = Object.fromEntries(
    Object.entries(aliases)
      .map(([targetName, candidates]) => [
        targetName,
        candidates
          .map((candidate) => sourceNames.get(candidate.toLowerCase().replace(/[^a-z0-9]/g, '')))
          .find((name) => name !== undefined),
      ])
      .filter((entry) => entry[1] !== undefined),
  );
  const missingBones = requiredBones.filter((name) => !names[name]);
  if (missingBones.length) {
    throw new Error(`${sourceLibrary} cannot map required Knight bones: ${missingBones.join(', ')}.`);
  }

  const retargeted = retargetClip(targetMesh, sourceMesh, sourceClip, { names, hip: 'pelvis' });
  const tracks = retargeted.tracks
    .map(mapRetargetedTrack)
    .filter((track) => track.name !== 'pelvis.position');
  if (tracks.length < 12) {
    throw new Error(`Retargeting "${clipName}" produced only ${tracks.length} usable Knight tracks.`);
  }
  outputClips.push(new THREE.AnimationClip(clipName, retargeted.duration, tracks, retargeted.blendMode));
}

const result = {
  source: 'Quaternius Universal Animation Library',
  license: 'CC0-1.0',
  target: 'Patch Animated Knight in Plate Armour, 22-bone skeleton',
  rootMotion: 'Pelvis translation tracks removed; in-place clips only.',
  clips: outputClips.map((clip) => clip.toJSON()),
};
const outputPath = resolve(projectRoot, 'public/assets/animations/quaternius/knight-combat-clips.json');
const output = JSON.stringify(result);
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, output);
console.log(`Wrote ${outputClips.length} retargeted clips (${Buffer.byteLength(output)} bytes) to ${outputPath}`);
for (const clip of outputClips) {
  console.log(`${clip.name}: ${clip.duration.toFixed(3)}s, ${clip.tracks.length} target tracks`);
}
