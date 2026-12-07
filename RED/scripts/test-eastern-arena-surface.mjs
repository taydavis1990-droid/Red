import assert from 'node:assert/strict';
import { flattenArenaSurfaceHeight } from '../src/world/ArenaSurface.ts';

const terrainHeight = (x, z) => (
  Math.sin(x * 0.19 + z * 0.08) * 0.3
  + Math.cos(z * 0.17 - x * 0.11) * 0.23
);
const centerHeight = terrainHeight(0, -21);
for (let radius = 0; radius <= 7.5; radius += 0.5) {
  for (let step = 0; step < 16; step++) {
    const angle = step * Math.PI / 8;
    const x = Math.cos(angle) * radius;
    const z = -21 + Math.sin(angle) * radius;
    assert.ok(
      Math.abs(flattenArenaSurfaceHeight(x, z, terrainHeight(x, z), centerHeight) - centerHeight) < 1e-10,
      `Eastern arena ground should be level at radius ${radius}`,
    );
  }
}

const outerX = 17;
const outerZ = -21;
assert.equal(
  flattenArenaSurfaceHeight(outerX, outerZ, terrainHeight(outerX, outerZ), centerHeight),
  terrainHeight(outerX, outerZ),
  'terrain remains unchanged beyond the arena blend radius',
);

console.log('Eastern arena surface checks passed.');
