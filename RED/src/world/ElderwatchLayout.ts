export const FLOOR_ONE_SPAWN = Object.freeze({ x: 10, z: 13 });

export const ELDERWATCH_FORT = Object.freeze({
  x: -15,
  z: -13,
  rotationY: Math.atan2(8, 15),
  towerLocalZ: 24.8,
  towerHeight: 13.5,
  towerCollisionRadius: 7.4,
});

export function elderwatchLocalToWorld(x: number, z: number): { x: number; z: number } {
  const cosine = Math.cos(ELDERWATCH_FORT.rotationY);
  const sine = Math.sin(ELDERWATCH_FORT.rotationY);
  return {
    x: ELDERWATCH_FORT.x + x * cosine + z * sine,
    z: ELDERWATCH_FORT.z - x * sine + z * cosine,
  };
}
