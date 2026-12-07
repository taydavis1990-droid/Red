export const TOWER_STAIRCASE = {
  startX: 18.5,
  centerZ: -21,
  stepCount: 18,
  treadDepth: 0.68,
  stepRise: 0.19,
  width: 4.8,
} as const;

export function staircaseStep(index: number, baseHeight: number) {
  if (!Number.isInteger(index) || index < 0 || index >= TOWER_STAIRCASE.stepCount) {
    throw new RangeError(`Staircase step index ${index} is out of range.`);
  }
  return {
    x: TOWER_STAIRCASE.startX + (index + 0.5) * TOWER_STAIRCASE.treadDepth,
    y: baseHeight + (index + 1) * TOWER_STAIRCASE.stepRise,
  };
}

export function staircaseTop(baseHeight: number) {
  return {
    x: TOWER_STAIRCASE.startX + TOWER_STAIRCASE.stepCount * TOWER_STAIRCASE.treadDepth + 0.85,
    y: baseHeight + TOWER_STAIRCASE.stepCount * TOWER_STAIRCASE.stepRise,
    z: TOWER_STAIRCASE.centerZ,
  };
}
