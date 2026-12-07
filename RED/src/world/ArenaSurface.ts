export function flattenArenaSurfaceHeight(
  x: number,
  z: number,
  surfaceHeight: number,
  arenaCenterHeight: number,
): number {
  const radius = Math.hypot(x, z + 21);
  const transition = Math.max(0, Math.min(1, (radius - 8) / 8));
  const blend = 1 - transition * transition * (3 - 2 * transition);
  return surfaceHeight + (arenaCenterHeight - surfaceHeight) * blend;
}
