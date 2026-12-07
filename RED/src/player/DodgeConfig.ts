export type DodgeDirection = 'forward' | 'backward' | 'left' | 'right';
export type DodgeAnimationState = 'dodgeForward' | 'dodgeLeft' | 'dodgeRight';

export const PLAYER_DODGE_CONFIG = {
  staminaCost: 18,
  invulnerabilityDuration: 0.36,
  recoveryCooldown: 0.55,
  staminaRecoveryDelay: 0.4,
  directions: {
    forward: { duration: 1.467, distance: 2.8, animation: 'dodgeForward' },
    backward: { duration: 0.62, distance: 1.85, animation: null },
    left: { duration: 1.3, distance: 2.6, animation: 'dodgeLeft' },
    right: { duration: 1.3, distance: 2.6, animation: 'dodgeRight' },
  },
} as const satisfies {
  staminaCost: number;
  invulnerabilityDuration: number;
  recoveryCooldown: number;
  staminaRecoveryDelay: number;
  directions: Record<DodgeDirection, {
    duration: number;
    distance: number;
    animation: DodgeAnimationState | null;
  }>;
};

export function getDodgeDirection(move: { x: number; y: number }): DodgeDirection {
  if (Math.hypot(move.x, move.y) < 0.12) return 'backward';
  if (Math.abs(move.x) > Math.abs(move.y)) return move.x < 0 ? 'left' : 'right';
  return move.y < 0 ? 'forward' : 'backward';
}

export function dodgeTravelFraction(progress: number): number {
  const clamped = Math.max(0, Math.min(1, progress));
  return clamped - Math.sin(Math.PI * 2 * clamped) / (Math.PI * 2);
}

export function isDodgeInvulnerable(elapsed: number): boolean {
  return elapsed >= 0 && elapsed < PLAYER_DODGE_CONFIG.invulnerabilityDuration;
}
