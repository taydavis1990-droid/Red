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
  const { GRAB3D_DWARF, PLAYER_CHARACTER_ASSETS } = await server.ssrLoadModule('/src/actors/CharacterAssetConfig.ts');
  const { GLTFCharacterRig } = await server.ssrLoadModule('/src/actors/GLTFCharacterRig.ts');
  const bytes = fs.readFileSync('public/assets/characters/races/dwarf-rigged-75k.glb');
  const gltf = await new Promise((resolve, reject) => {
    new GLTFLoader().parse(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
      resolve,
      reject,
    );
  });

  assert.equal(PLAYER_CHARACTER_ASSETS.Dwarf, GRAB3D_DWARF, 'Dwarf uses its imported runtime model');
  assert.deepEqual(gltf.animations.map(({ name }) => name).sort(), ['run', 'walk']);
  assert.ok(gltf.animations.every(({ tracks }) => tracks.some(({ name }) => name === 'Hips.position')),
    'source locomotion clips contain root translation');

  rig = new GLTFCharacterRig(
    { scene: clone(gltf.scene), animations: gltf.animations },
    GRAB3D_DWARF,
    { releaseModel() {} },
  );
  assert.ok(rig.model.getObjectByName('RightHand') instanceof THREE.Bone,
    'the configured weapon socket is an animated bone');
  for (const name of ['walk', 'run']) {
    assert.ok(!rig.animationByName.get(name).tracks.some(({ name: track }) => track === 'Hips.position'),
      `${name} root translation is removed for physics-driven movement`);
  }

  rig.update(1 / 60, 0.5, false, false, false, false, false, false);
  assert.ok(rig.actions.has('walk'), 'normal movement selects the walk clip');
  rig.update(0.21, 0.5, true, false, false, false, false, false);
  assert.ok(rig.actions.has('run'), 'sprinting selects the available run clip');

  rig.model.updateMatrixWorld(true);
  const head = rig.model.getObjectByName('Head');
  assert.ok(head instanceof THREE.Bone, 'the Dwarf head bone remains in model scale');
  const headHeight = head.getWorldPosition(new THREE.Vector3()).y;
  assert.ok(headHeight < GRAB3D_DWARF.targetHeight * 1.25,
    'skeleton animation transforms remain within the configured character height');
  const bounds = new THREE.Box3().setFromObject(rig.model);
  assert.ok(Math.abs((bounds.max.y - bounds.min.y) - GRAB3D_DWARF.targetHeight) < 0.02,
    'the model scales to its configured height');
  assert.ok(Math.abs(bounds.min.y) < 0.02, 'the model remains grounded');

  console.log('Dwarf character rig checks passed.');
} finally {
  rig?.dispose();
  await server.close();
}
