import * as THREE from 'three';
import * as RAPIER from '@dimforge/rapier3d-compat';

export class CameraManager {
  mode: 'third-person' | 'first-person' = 'third-person';
  yaw = 0;
  pitch = -0.12;
  private readonly offset = new THREE.Vector3();
  private readonly desiredPosition = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly rayDirection = new THREE.Vector3();
  private cameraInitialized = false;
  private impactRemaining = 0;
  private impactStrength = 0;
  lastObstruction: { colliderHandle: number; label: string } | null = null;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly physics: RAPIER.World,
    private readonly playerColliderHandle: number,
  ) {}

  toggle(): void {
    this.mode = this.mode === 'third-person' ? 'first-person' : 'third-person';
    this.cameraInitialized = false;
  }

  triggerCombatImpact(heavy: boolean): void {
    this.impactRemaining = 0.12;
    this.impactStrength = Math.max(this.impactStrength, heavy ? 0.065 : 0.025);
  }

  update(
    player: THREE.Group,
    lookX: number,
    lookY: number,
    delta: number,
    sensitivity = 0.003,
    eyeHeight = 1.48,
    targetHeight = 1.05,
    setPlayerFacing = true,
    thirdPersonHeight = 2.45,
  ): void {
    this.yaw -= lookX * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - lookY * sensitivity, -1.15, 0.65);
    if (setPlayerFacing) player.rotation.y = this.yaw + Math.PI;
    const impact = this.getImpactOffset(delta);
    player.visible = this.mode !== 'first-person';
    const height = this.mode === 'first-person' ? eyeHeight : targetHeight;
    this.lookTarget.set(player.position.x, player.position.y + height, player.position.z);
    if (this.mode === 'first-person') {
      this.camera.position.copy(this.lookTarget).y += impact;
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      this.cameraInitialized = false;
      this.lastObstruction = null;
      return;
    }
    const distance = 4.8;
    this.offset.set(
      Math.sin(this.yaw) * Math.cos(this.pitch) * distance,
      thirdPersonHeight - Math.sin(this.pitch) * distance,
      Math.cos(this.yaw) * Math.cos(this.pitch) * distance,
    );
    this.desiredPosition.copy(this.lookTarget).add(this.offset);
    this.desiredPosition.y += impact;
    this.rayDirection.copy(this.desiredPosition).sub(this.lookTarget);
    const cameraDistance = this.rayDirection.length();
    this.rayDirection.normalize();
    const obstruction = this.physics.queryPipeline.castRay(
      this.physics.bodies,
      this.physics.colliders,
      new RAPIER.Ray(this.lookTarget, this.rayDirection),
      cameraDistance,
      true,
      undefined,
      undefined,
      this.playerColliderHandle,
      undefined,
      (colliderHandle) => {
        const userData = this.physics.colliders.get(colliderHandle)?.parent()?.userData;
        if (!userData || typeof userData !== 'object' || !('kind' in userData)) return true;
        return userData.kind !== 'boss' && userData.kind !== 'creature';
      },
    );
    const obstacleBody = obstruction?.collider.parent()?.userData;
    const obstacleLabel = obstacleBody && typeof obstacleBody === 'object'
      && 'label' in obstacleBody && typeof obstacleBody.label === 'string'
      ? obstacleBody.label
      : 'unlabeled collider';
    this.lastObstruction = obstruction
      ? { colliderHandle: obstruction.collider.handle, label: obstacleLabel }
      : null;
    if (obstruction) {
      const safeDistance = Math.max(0.25, obstruction.timeOfImpact - 0.3);
      this.desiredPosition.copy(this.lookTarget).addScaledVector(
        this.rayDirection,
        Math.min(cameraDistance, safeDistance),
      );
    }
    if (!this.cameraInitialized) {
      this.camera.position.copy(this.desiredPosition);
      this.cameraInitialized = true;
    } else {
      const smoothing = 1 - Math.exp(-12 * Math.max(0, delta));
      this.camera.position.lerp(this.desiredPosition, smoothing);
    }
    this.camera.lookAt(this.lookTarget);
  }

  private getImpactOffset(delta: number): number {
    if (this.impactRemaining <= 0) return 0;
    const progress = 1 - this.impactRemaining / 0.12;
    const offset = Math.sin(progress * Math.PI) * this.impactStrength;
    this.impactRemaining = Math.max(0, this.impactRemaining - delta);
    if (this.impactRemaining === 0) this.impactStrength = 0;
    return offset;
  }
}
