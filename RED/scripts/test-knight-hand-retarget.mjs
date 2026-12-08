import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { createServer } from 'vite';
import { alignRetargetedBoneToBindPose } from '../src/actors/AnimationRetarget.ts';

globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });

const bytes = fs.readFileSync('public/assets/characters/patch-knight/animatedKnightInPlateArmour.glb');
const gltf = await new Promise((resolve, reject) => {
  new GLTFLoader().parse(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    '',
    resolve,
    reject,
  );
});
let leftHand;
gltf.scene.traverse((object) => {
  if (object instanceof THREE.Bone && object.name === 'hand_L') leftHand = object;
});
assert.ok(leftHand, 'Knight GLB exposes the hand_L bind bone');

const payload = JSON.parse(fs.readFileSync(
  'public/assets/animations/quaternius/knight-combat-clips.json',
  'utf8',
));
assert.equal(payload.clips.length, 16);
let correctedCount = 0;
for (const jsonClip of payload.clips) {
  const clip = THREE.AnimationClip.parse(jsonClip);
  const sourceTrack = clip.tracks.find((track) => track.name === 'hand_L.quaternion');
  if (!sourceTrack) continue;

  const alignedClip = alignRetargetedBoneToBindPose(clip, 'hand_L', leftHand.quaternion);
  const alignedTrack = alignedClip.tracks.find((track) => track.name === 'hand_L.quaternion');
  assert.ok(alignedTrack, `${clip.name} retains its authored left-wrist track`);
  assert.ok(
    new THREE.Quaternion().fromArray(alignedTrack.values, 0).angleTo(leftHand.quaternion) < 1e-5,
    `${clip.name} begins in the Knight's left-hand bind orientation`,
  );

  for (let offset = 4; offset < sourceTrack.values.length; offset += 4) {
    const sourcePrevious = new THREE.Quaternion().fromArray(sourceTrack.values, offset - 4);
    const sourceCurrent = new THREE.Quaternion().fromArray(sourceTrack.values, offset);
    const alignedPrevious = new THREE.Quaternion().fromArray(alignedTrack.values, offset - 4);
    const alignedCurrent = new THREE.Quaternion().fromArray(alignedTrack.values, offset);
    const sourceDelta = sourcePrevious.invert().multiply(sourceCurrent);
    const alignedDelta = alignedPrevious.invert().multiply(alignedCurrent);
    assert.ok(sourceDelta.angleTo(alignedDelta) < 1e-3,
      `${clip.name} preserves authored wrist motion`);
  }

  const sourceRightHand = clip.tracks.find((track) => track.name === 'hand_R.quaternion');
  const alignedRightHand = alignedClip.tracks.find((track) => track.name === 'hand_R.quaternion');
  assert.deepEqual(alignedRightHand?.values, sourceRightHand?.values,
    `${clip.name} leaves right-hand animation unchanged`);
  correctedCount++;
}

assert.equal(correctedCount, 16, 'all retargeted clips include corrected left-wrist orientation');
console.log(`Knight hand retarget checks passed for ${correctedCount} clips.`);

const server = await createServer({
  configFile: './vite.config.ts',
  server: { middlewareMode: true },
  appType: 'custom',
});
let rig;
try {
  const [{ GLTFCharacterRig }, { PATCH_ANIMATED_KNIGHT }] = await Promise.all([
    server.ssrLoadModule('/src/actors/GLTFCharacterRig.ts'),
    server.ssrLoadModule('/src/actors/CharacterAssetConfig.ts'),
  ]);
  rig = new GLTFCharacterRig(
    { scene: clone(gltf.scene), animations: gltf.animations },
    PATCH_ANIMATED_KNIGHT,
    { releaseModel() {} },
    payload.clips.map((clip) => THREE.AnimationClip.parse(clip)),
  );
  const weaponHand = rig.model.getObjectByName('hand_R');
  assert.ok(weaponHand instanceof THREE.Bone, 'Knight rig exposes its weapon-hand bone');

  const frameDuration = 1 / 30;
  for (let frame = 0; frame < 60; frame++) {
    rig.update(frameDuration, 0, false, false, false, false, false, false);
  }
  rig.model.updateMatrixWorld(true);
  const idleHandPosition = rig.model.worldToLocal(weaponHand.getWorldPosition(new THREE.Vector3()));
  const hitWindow = PATCH_ANIMATED_KNIGHT.attackTimings.light[1];
  const forwardTravelDuringHit = [];

  for (let frame = 1; frame <= Math.ceil(hitWindow.hitEnd / frameDuration); frame++) {
    const elapsed = frame * frameDuration;
    rig.update(frameDuration, 0, false, true, false, false, false, false, 1);
    rig.model.updateMatrixWorld(true);
    if (elapsed < hitWindow.hitStart || elapsed > hitWindow.hitEnd) continue;

    const handPosition = rig.model.worldToLocal(weaponHand.getWorldPosition(new THREE.Vector3()));
    forwardTravelDuringHit.push(handPosition.z - idleHandPosition.z);
  }

  assert.ok(forwardTravelDuringHit.length > 0, 'Knight combo two samples its configured hit window');
  assert.ok(
    Math.min(...forwardTravelDuringHit) > 0.05,
    `Knight combo two moves its weapon hand forward throughout the hit window (${forwardTravelDuringHit.map((distance) => distance.toFixed(3)).join(', ')}m)`,
  );
  console.log('Knight combo-two hit-window direction check passed.');
} finally {
  rig?.dispose();
  await server.close();
}
