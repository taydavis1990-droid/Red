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

const rigs = [];
try {
  const { ElfMageRig } = await server.ssrLoadModule('/src/actors/ElfMageRig.ts');
  const bytes = fs.readFileSync('elf-rigged.glb');
  const gltf = await new Promise((resolve, reject) => {
    new GLTFLoader().parse(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
      resolve,
      reject,
    );
  });

  for (let sequence = 0; sequence < 3; sequence++) {
    const rig = new ElfMageRig(
      { scene: clone(gltf.scene), animations: gltf.animations },
      1.72,
      { releaseModel() {} },
    );
    rigs.push(rig);
    rig.model.updateMatrixWorld(true);
    const initialPosition = rig.weaponSocket.getWorldPosition(new THREE.Vector3());
    const initialForwardPosition = rig.model.worldToLocal(initialPosition.clone());
    const initialRotation = rig.weaponSocket.getWorldQuaternion(new THREE.Quaternion());
    const supportHand = rig.model.getObjectByName('hand_L');
    assert.ok(supportHand instanceof THREE.Bone, 'Elf rig exposes its support-hand bone.');
    const initialSupportHandPosition = supportHand.getWorldPosition(new THREE.Vector3());
    rig.update(1 / 60, 0, false, true, false, false, false, false, sequence);
    rig.update(11 / 60, 0, false, true, false, false, false, false, sequence);
    rig.model.updateMatrixWorld(true);
    const hitPosition = rig.model.worldToLocal(
      rig.weaponSocket.getWorldPosition(new THREE.Vector3()),
    );
    const forwardHitTravel = hitPosition.z - initialForwardPosition.z;
    rig.update(4 / 60, 0, false, true, false, false, false, false, sequence);
    rig.model.updateMatrixWorld(true);

    const swingPosition = rig.weaponSocket.getWorldPosition(new THREE.Vector3());
    const swingRotation = rig.weaponSocket.getWorldQuaternion(new THREE.Quaternion());
    const supportHandSwingPosition = supportHand.getWorldPosition(new THREE.Vector3());
    const supportHandTravel = supportHandSwingPosition.distanceTo(initialSupportHandPosition);
    assert.ok(swingPosition.distanceTo(initialPosition) > 0.5,
      `Elf combo ${sequence + 1} moves the weapon hand through a visible swing arc`);
    assert.ok(2 * Math.acos(Math.abs(swingRotation.dot(initialRotation))) > 0.9,
      `Elf combo ${sequence + 1} rotates the weapon through a visible swing`);
    assert.ok(forwardHitTravel > 0.1,
      `Elf combo ${sequence + 1} swings its weapon hand toward the front at impact ` +
      `(travel ${forwardHitTravel.toFixed(2)} m)`);
    assert.ok(supportHandTravel > 0.18,
      `Elf combo ${sequence + 1} visibly moves the support arm during the sword swing ` +
      `(travel ${supportHandTravel.toFixed(2)} m)`);
  }

  console.log('Elf Mage attack animation checks passed.');
} finally {
  rigs.forEach((rig) => rig.dispose());
  await server.close();
}
