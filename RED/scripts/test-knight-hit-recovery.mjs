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

let rig;
try {
  const [
    { PATCH_ANIMATED_KNIGHT },
    { GLTFCharacterRig },
  ] = await Promise.all([
    server.ssrLoadModule('/src/actors/CharacterAssetConfig.ts'),
    server.ssrLoadModule('/src/actors/GLTFCharacterRig.ts'),
  ]);
  const bytes = fs.readFileSync(`public/${PATCH_ANIMATED_KNIGHT.path}`);
  const gltf = await new Promise((resolve, reject) => {
    new GLTFLoader().parse(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
      resolve,
      reject,
    );
  });
  const clips = JSON.parse(fs.readFileSync(
    `public/${PATCH_ANIMATED_KNIGHT.animationLibraryPath}`,
    'utf8',
  )).clips.map((clip) => THREE.AnimationClip.parse(clip));
  assert.ok(clips.some(({ name }) => name === PATCH_ANIMATED_KNIGHT.animations.hit),
    'the Knight hit-reaction clip is present');

  rig = new GLTFCharacterRig(
    { scene: clone(gltf.scene), animations: gltf.animations },
    PATCH_ANIMATED_KNIGHT,
    { releaseModel() {} },
    clips,
  );
  rig.triggerHitReaction(-0.06, 0, false);
  for (let frame = 0; frame < 150; frame++) {
    rig.update(1 / 60, 0, false, false, frame === 0, false, false, false);
  }

  const hitAction = rig.actions.get(PATCH_ANIMATED_KNIGHT.animations.hit);
  assert.ok(hitAction, 'the hit-reaction action was created');
  assert.ok(hitAction.getEffectiveWeight() < 0.01,
    'the completed hit animation fades out instead of holding its final leaned pose');
  assert.equal(rig.activeTransient, null, 'the Knight returns to a normal non-transient state');
  assert.equal(rig.activeAction?.getClip().name, PATCH_ANIMATED_KNIGHT.animations.idle,
    'the idle animation resumes after the hit reaction');

  console.log('Knight hit-reaction recovery checks passed.');
} finally {
  rig?.dispose();
  await server.close();
}
