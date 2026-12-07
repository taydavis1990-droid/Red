import * as THREE from 'three';

export interface WeaponBladePose {
  hilt: THREE.Vector3;
  tip: THREE.Vector3;
}

export interface WeaponHitCapsule {
  start: THREE.Vector3;
  end: THREE.Vector3;
  radius: number;
}

export interface WeaponSweep {
  previous: WeaponBladePose;
  current: WeaponBladePose;
}

export function clipWeaponSweepToHitWindow(
  previous: WeaponBladePose,
  current: WeaponBladePose,
  frameStart: number,
  frameEnd: number,
  hitStart: number,
  hitEnd: number,
): WeaponSweep | null {
  if (frameEnd < frameStart || hitEnd < hitStart) return null;
  const activeStart = Math.max(frameStart, hitStart);
  const activeEnd = Math.min(frameEnd, hitEnd);
  if (activeEnd < activeStart) return null;

  const frameDuration = frameEnd - frameStart;
  const startFraction = frameDuration > 0 ? (activeStart - frameStart) / frameDuration : 0;
  const endFraction = frameDuration > 0 ? (activeEnd - frameStart) / frameDuration : 0;
  return {
    previous: interpolatePose(previous, current, startFraction),
    current: interpolatePose(previous, current, endFraction),
  };
}

export function sweptBladeIntersectsCapsule(
  sweep: WeaponSweep,
  capsule: WeaponHitCapsule,
  bladeRadius = 0.045,
): boolean {
  const combinedRadius = Math.max(0, capsule.radius) + Math.max(0, bladeRadius);
  const collisionDistanceSquared = combinedRadius * combinedRadius;
  const previousPoint = new THREE.Vector3();
  const currentPoint = new THREE.Vector3();

  for (let sample = 0; sample <= 5; sample++) {
    const bladeFraction = sample / 5;
    previousPoint.lerpVectors(sweep.previous.hilt, sweep.previous.tip, bladeFraction);
    currentPoint.lerpVectors(sweep.current.hilt, sweep.current.tip, bladeFraction);
    if (segmentDistanceSquared(
      previousPoint,
      currentPoint,
      capsule.start,
      capsule.end,
    ) <= collisionDistanceSquared) {
      return true;
    }
  }
  return false;
}

function interpolatePose(
  previous: WeaponBladePose,
  current: WeaponBladePose,
  fraction: number,
): WeaponBladePose {
  return {
    hilt: previous.hilt.clone().lerp(current.hilt, fraction),
    tip: previous.tip.clone().lerp(current.tip, fraction),
  };
}

function segmentDistanceSquared(
  firstStart: THREE.Vector3,
  firstEnd: THREE.Vector3,
  secondStart: THREE.Vector3,
  secondEnd: THREE.Vector3,
): number {
  const firstDirection = firstEnd.clone().sub(firstStart);
  const secondDirection = secondEnd.clone().sub(secondStart);
  const startDelta = firstStart.clone().sub(secondStart);
  const firstLengthSquared = firstDirection.lengthSq();
  const secondLengthSquared = secondDirection.lengthSq();
  const epsilon = 1e-8;
  let firstFraction: number;
  let secondFraction: number;

  if (firstLengthSquared <= epsilon && secondLengthSquared <= epsilon) {
    return startDelta.lengthSq();
  }
  if (firstLengthSquared <= epsilon) {
    firstFraction = 0;
    secondFraction = THREE.MathUtils.clamp(
      secondDirection.dot(startDelta) / secondLengthSquared,
      0,
      1,
    );
  } else {
    const firstProjection = firstDirection.dot(startDelta);
    if (secondLengthSquared <= epsilon) {
      secondFraction = 0;
      firstFraction = THREE.MathUtils.clamp(-firstProjection / firstLengthSquared, 0, 1);
    } else {
      const directionDot = firstDirection.dot(secondDirection);
      const denominator = firstLengthSquared * secondLengthSquared - directionDot * directionDot;
      firstFraction = denominator > epsilon
        ? THREE.MathUtils.clamp(
          (directionDot * secondDirection.dot(startDelta) - firstProjection * secondLengthSquared)
            / denominator,
          0,
          1,
        )
        : 0;
      secondFraction = (directionDot * firstFraction + secondDirection.dot(startDelta))
        / secondLengthSquared;
      if (secondFraction < 0) {
        secondFraction = 0;
        firstFraction = THREE.MathUtils.clamp(-firstProjection / firstLengthSquared, 0, 1);
      } else if (secondFraction > 1) {
        secondFraction = 1;
        firstFraction = THREE.MathUtils.clamp(
          (directionDot - firstProjection) / firstLengthSquared,
          0,
          1,
        );
      }
    }
  }

  const closestDelta = startDelta
    .addScaledVector(firstDirection, firstFraction)
    .addScaledVector(secondDirection, -secondFraction);
  return closestDelta.lengthSq();
}
