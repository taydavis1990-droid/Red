import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ELDERWATCH_FORT,
  FLOOR_ONE_SPAWN,
  elderwatchLocalToWorld,
} from '../src/world/ElderwatchLayout.ts';

const fortPath = 'public/assets/environment/architecture/modular_fort_01/modular_fort_01_1k.gltf';
const fort = JSON.parse(fs.readFileSync(fortPath, 'utf8'));
const towerNode = fort.nodes.find((node) => node.name === 'modular_fort_01_tower_round');
assert.ok(towerNode?.mesh !== undefined, 'Elderwatch tower model is present');

const towerMesh = fort.meshes[towerNode.mesh];
let towerRadius = 0;
for (const primitive of towerMesh.primitives) {
  const bounds = fort.accessors[primitive.attributes.POSITION];
  towerRadius = Math.max(
    towerRadius,
    Math.abs(bounds.min[0]),
    Math.abs(bounds.max[0]),
    Math.abs(bounds.min[2]),
    Math.abs(bounds.max[2]),
  );
}

const tower = elderwatchLocalToWorld(0, ELDERWATCH_FORT.towerLocalZ);
const originalSpawn = { x: 0, z: 13 };
const dragon = { x: 0, z: -21 };
const playerRadius = 0.38;

function distanceToSegment(point, start, end) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.z - start.z) * dz) / lengthSquared));
  return Math.hypot(point.x - (start.x + dx * t), point.z - (start.z + dz * t));
}

assert.ok(
  Math.hypot(originalSpawn.x - tower.x, originalSpawn.z - tower.z)
    < ELDERWATCH_FORT.towerCollisionRadius + playerRadius,
  'original Floor 1 spawn overlaps the tower collider',
);
assert.ok(
  distanceToSegment(tower, originalSpawn, dragon) < towerRadius,
  'original spawn-to-dragon sightline passes through the rendered tower',
);
assert.ok(
  Math.hypot(FLOOR_ONE_SPAWN.x - tower.x, FLOOR_ONE_SPAWN.z - tower.z)
    > towerRadius + playerRadius,
  'new Floor 1 spawn clears the rendered tower and player capsule',
);
assert.ok(
  Math.hypot(FLOOR_ONE_SPAWN.x - tower.x, FLOOR_ONE_SPAWN.z - tower.z)
    > towerRadius + 4.8,
  'the third-person camera orbit around the new spawn clears the rendered tower',
);
assert.ok(
  distanceToSegment(tower, FLOOR_ONE_SPAWN, dragon) > towerRadius,
  'new spawn-to-dragon sightline clears the rendered tower',
);
const initialCameraPosition = { x: FLOOR_ONE_SPAWN.x, z: FLOOR_ONE_SPAWN.z + 4.8 };
assert.ok(
  distanceToSegment(tower, initialCameraPosition, dragon) > towerRadius,
  'initial third-person camera-to-dragon sightline clears the rendered tower',
);
assert.ok(
  Math.hypot(FLOOR_ONE_SPAWN.x - dragon.x, FLOOR_ONE_SPAWN.z - dragon.z) < 42,
  'the dragon remains within its encounter activation radius',
);

console.log(`Eastern Dragon spawn checks passed (tower radius ${towerRadius.toFixed(2)}m).`);
