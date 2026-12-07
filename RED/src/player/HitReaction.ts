import * as THREE from 'three';

export interface HitReactionPose {
  duration: number;
  pitch: number;
  roll: number;
}

export function calculateHitReactionPose(
  localSourceDirection: THREE.Vector3,
  heavy: boolean,
): HitReactionPose {
  const magnitude = heavy ? 0.22 : 0.1;
  const frontBack = Math.abs(localSourceDirection.z) > 0.4
    ? localSourceDirection.z > 0 ? -0.58 : 0.72
    : 0;
  const side = Math.abs(localSourceDirection.x) > 0.35
    ? localSourceDirection.x < 0 ? -0.64 : 0.64
    : 0;
  return {
    duration: heavy ? 0.74 : 0.44,
    pitch: magnitude * frontBack,
    roll: magnitude * side,
  };
}
