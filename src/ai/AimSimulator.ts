export interface Vec2 { x: number; y: number; }

export interface AimState {
  currentAngle: Vec2;  // current pitch, yaw
  targetAngle: Vec2;   // desired pitch, yaw
  reactionTimer: number; // seconds remaining before bot can aim
}

export type AimDifficulty = 'easy' | 'medium' | 'hard' | 'pro';

export const AIM_DIFFICULTY_PARAMS: Record<AimDifficulty, {
  reactionTimeMs: number;   // ms before starting to aim
  aimSpeed: number;         // lerp speed multiplier
  noiseRadius: number;      // gaussian noise spread
  burstAccuracy: number;    // accuracy during burst (0-1)
}> = {
  easy:   { reactionTimeMs: 700, aimSpeed: 3.5,  noiseRadius: 0.035, burstAccuracy: 0.3 },
  medium: { reactionTimeMs: 450, aimSpeed: 6.0,  noiseRadius: 0.018, burstAccuracy: 0.55 },
  hard:   { reactionTimeMs: 250, aimSpeed: 9.0,  noiseRadius: 0.008, burstAccuracy: 0.75 },
  pro:    { reactionTimeMs: 120, aimSpeed: 14.0, noiseRadius: 0.002, burstAccuracy: 0.92 },
};

export function createAimState(): AimState {
  return {
    currentAngle: { x: 0, y: 0 },
    targetAngle: { x: 0, y: 0 },
    reactionTimer: 0,
  };
}

export function setTarget(state: AimState, targetAngle: Vec2, difficulty: AimDifficulty): AimState {
  const params = AIM_DIFFICULTY_PARAMS[difficulty];
  return {
    ...state,
    targetAngle: { x: targetAngle.x, y: targetAngle.y },
    reactionTimer: params.reactionTimeMs / 1000,
  };
}

function wrapAngleDiff(diff: number): number {
  let d = diff;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function gaussianNoise(stddev: number): number {
  // Box-Muller transform (guard log(0))
  const u1 = Math.max(1e-7, Math.random());
  const u2 = Math.random();
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return z0 * stddev;
}

/**
 * Predicts target aim angle compensating for moving target velocity.
 */
export function computeLeadTargetAngle(
  shooterEye: { x: number; y: number; z: number },
  targetPos: { x: number; y: number; z: number },
  targetVel: { x: number; y: number; z: number },
  difficulty: AimDifficulty,
): Vec2 {
  const leadScale = difficulty === 'pro' ? 0.16 : difficulty === 'hard' ? 0.11 : difficulty === 'medium' ? 0.05 : 0.0;
  const dist = Math.hypot(targetPos.x - shooterEye.x, targetPos.y - shooterEye.y, targetPos.z - shooterEye.z);
  const t = Math.min(0.24, (dist / 120) + leadScale);
  const px = targetPos.x + targetVel.x * t;
  const py = targetPos.y + targetVel.y * t * 0.35;
  const pz = targetPos.z + targetVel.z * t;
  const dx = px - shooterEye.x;
  const dy = py - shooterEye.y;
  const dz = pz - shooterEye.z;
  const dist2d = Math.hypot(dx, dz);
  return {
    x: Math.atan2(dy, Math.max(0.001, dist2d)),
    y: Math.atan2(-dx, -dz),
  };
}

export function updateAim(state: AimState, dt: number, difficulty: AimDifficulty): AimState {
  const params = AIM_DIFFICULTY_PARAMS[difficulty];

  // Decrement reaction timer
  const newReactionTimer = Math.max(0, state.reactionTimer - dt);

  // If still reacting, don't move aim
  if (newReactionTimer > 0) {
    return {
      ...state,
      reactionTimer: newReactionTimer,
    };
  }

  // Smooth exponential lerp with shortest-arc yaw wrap-around
  const lerpFactor = Math.min(1, 1 - Math.exp(-params.aimSpeed * dt));
  const dx = state.targetAngle.x - state.currentAngle.x;
  const dy = wrapAngleDiff(state.targetAngle.y - state.currentAngle.y);

  const newAngle: Vec2 = {
    x: Math.max(-1.35, Math.min(1.35, state.currentAngle.x + dx * lerpFactor + gaussianNoise(params.noiseRadius))),
    y: wrapAngle(state.currentAngle.y + dy * lerpFactor + gaussianNoise(params.noiseRadius)),
  };

  return {
    ...state,
    currentAngle: newAngle,
    reactionTimer: 0,
  };
}

export function getAimError(state: AimState): number {
  const dx = state.currentAngle.x - state.targetAngle.x;
  const dy = wrapAngleDiff(state.currentAngle.y - state.targetAngle.y);
  return Math.sqrt(dx * dx + dy * dy);
}

export function isAimReady(state: AimState, threshold: number = 0.05): boolean {
  return getAimError(state) < threshold;
}
