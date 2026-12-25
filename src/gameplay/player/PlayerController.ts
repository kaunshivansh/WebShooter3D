// PlayerController.ts — Pure player movement physics with capsule-based collision.
// No React, no Three.js. All geometry uses plain number/object types.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Collider {
  min: Vec3;
  max: Vec3;
}

export interface CapsuleConfig {
  radius: number;
  height: number;
}

export interface MoveResult {
  position: Vec3;
  velocity: Vec3;
  onGround: boolean;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function length(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

function normalize(v: Vec3): Vec3 {
  const len = length(v);
  if (len === 0) return { x: 0, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Projects velocity onto the surface plane (edge sliding).
 * If dot(velocity, normal) < 0, removes the component of velocity along the normal.
 */
export function resolveCollision(velocity: Vec3, surfaceNormal: Vec3): Vec3 {
  const d = dot(velocity, surfaceNormal);
  if (d < 0) {
    return {
      x: velocity.x - surfaceNormal.x * d,
      y: velocity.y - surfaceNormal.y * d,
      z: velocity.z - surfaceNormal.z * d,
    };
  }
  return { ...velocity };
}

/**
 * Tests if a capsule at `position` overlaps with an AABB collider.
 * The capsule extends from position.y - capsule.height to position.y + 0.1
 * with horizontal radius capsule.radius.
 */
export function capsuleOverlapsAABB(
  position: Vec3,
  capsule: CapsuleConfig,
  collider: Collider,
): boolean {
  const capsuleBottom = position.y - capsule.height;
  const capsuleTop = position.y + 0.1;

  // Vertical overlap check
  if (capsuleTop < collider.min.y || capsuleBottom > collider.max.y) {
    return false;
  }

  // Horizontal overlap: closest point on AABB to capsule center axis
  const closestX = clamp(position.x, collider.min.x, collider.max.x);
  const closestZ = clamp(position.z, collider.min.z, collider.max.z);

  const dx = position.x - closestX;
  const dz = position.z - closestZ;
  const distSq = dx * dx + dz * dz;

  return distSq <= capsule.radius * capsule.radius;
}

/**
 * Checks if the player can stair-step over an obstacle.
 * Returns whether stepping is possible and the Y position after the step.
 */
export function canStairStep(
  position: Vec3,
  velocity: Vec3,
  colliders: Collider[],
  capsule: CapsuleConfig,
  stepHeight: number = 0.22,
): { canStep: boolean; newY: number } {
  // Raise position by stepHeight and try moving forward
  const raisedPos: Vec3 = {
    x: position.x + velocity.x,
    y: position.y + stepHeight,
    z: position.z + velocity.z,
  };

  // Check if raised position collides with anything
  const collidesAtRaised = colliders.some((c) =>
    capsuleOverlapsAABB(raisedPos, capsule, c),
  );

  if (collidesAtRaised) {
    return { canStep: false, newY: position.y };
  }

  // Sweep downward to find ground
  let groundY = position.y;
  const sweepSteps = 10;
  const sweepDelta = stepHeight / sweepSteps;

  for (let i = 0; i <= sweepSteps; i++) {
    const testY = raisedPos.y - sweepDelta * i;
    const testPos: Vec3 = { x: raisedPos.x, y: testY, z: raisedPos.z };

    const collides = colliders.some((c) =>
      capsuleOverlapsAABB(testPos, capsule, c),
    );

    if (collides) {
      // Ground found just above this position
      groundY = testY + sweepDelta;
      return { canStep: true, newY: groundY };
    }
  }

  // No ground found within step range – can step but land at original height
  return { canStep: true, newY: position.y };
}

/**
 * Checks if a slope is walkable based on its surface normal.
 * Returns walkability and the slide direction if the slope is too steep.
 */
export function checkSlopeAngle(
  surfaceNormal: Vec3,
  maxSlopeAngle: number = 45,
): { walkable: boolean; slideDirection: Vec3 } {
  const maxCos = Math.cos((maxSlopeAngle * Math.PI) / 180);
  const normalised = normalize(surfaceNormal);

  if (normalised.y >= maxCos) {
    return { walkable: true, slideDirection: { x: 0, y: 0, z: 0 } };
  }

  // Compute slide direction: gravity projected onto the slope surface
  // slideDir = gravity - normal * dot(gravity, normal)
  const gravity: Vec3 = { x: 0, y: -1, z: 0 };
  const d = dot(gravity, normalised);
  const slideDirection = normalize({
    x: gravity.x - normalised.x * d,
    y: gravity.y - normalised.y * d,
    z: gravity.z - normalised.z * d,
  });

  return { walkable: false, slideDirection };
}

/**
 * Smoothly interpolates crouch height using exponential lerp.
 */
export function lerpCrouchHeight(
  currentHeight: number,
  targetHeight: number,
  dt: number,
  speed: number = 12,
): number {
  const t = 1 - Math.exp(-speed * dt);
  return currentHeight + (targetHeight - currentHeight) * t;
}

/**
 * Pushes a capsule horizontally out of an overlapping AABB using minimum translation vector (circle vs AABB).
 * Prevents corner snagging and keeps movement buttery smooth along angled prop edges.
 */
export function depenetrateCapsuleHorizontal(
  position: Vec3,
  capsule: CapsuleConfig,
  collider: Collider,
): Vec3 {
  const capsuleBottom = position.y - capsule.height;
  const capsuleTop = position.y + 0.1;
  // Ignore floor slabs below step tolerance or overhead surfaces
  if (capsuleTop <= collider.min.y || capsuleBottom >= collider.max.y) {
    return position;
  }

  const closestX = clamp(position.x, collider.min.x, collider.max.x);
  const closestZ = clamp(position.z, collider.min.z, collider.max.z);
  const dx = position.x - closestX;
  const dz = position.z - closestZ;
  const distSq = dx * dx + dz * dz;
  const r = capsule.radius;

  if (distSq >= r * r) return position;

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = r - dist;
    return {
      x: position.x + (dx / dist) * push,
      y: position.y,
      z: position.z + (dz / dist) * push,
    };
  }

  // Center is inside AABB: push out along nearest face
  const left = Math.abs(position.x - collider.min.x);
  const right = Math.abs(collider.max.x - position.x);
  const front = Math.abs(position.z - collider.min.z);
  const back = Math.abs(collider.max.z - position.z);
  const minPen = Math.min(left, right, front, back);
  if (minPen === left) return { x: collider.min.x - r, y: position.y, z: position.z };
  if (minPen === right) return { x: collider.max.x + r, y: position.y, z: position.z };
  if (minPen === front) return { x: position.x, y: position.y, z: collider.min.z - r };
  return { x: position.x, y: position.y, z: collider.max.z + r };
}

/**
 * Main movement function. Moves the player with capsule collision, stair
 * stepping, edge sliding, clean floor/ceiling snapping, and horizontal depenetration.
 */
export function moveWithCapsuleCollision(
  position: Vec3,
  velocity: Vec3,
  dt: number,
  capsule: CapsuleConfig,
  colliders: Collider[],
  stepHeight: number = 0.22,
): MoveResult {
  const MAP_MIN = -57.2;
  const MAP_MAX = 57.2;

  let pos: Vec3 = { ...position };
  let vel: Vec3 = { ...velocity };
  let onGround = false;

  // ── X axis ──────────────────────────────────────────────────────────────
  const dx = vel.x * dt;
  const nextX: Vec3 = { x: pos.x + dx, y: pos.y, z: pos.z };
  const collidesX = colliders.some((c) =>
    capsuleOverlapsAABB(nextX, capsule, c),
  );

  if (!collidesX) {
    pos.x = nextX.x;
  } else {
    // Try stair stepping (ensure subtle velocity still climbs ramps smoothly)
    const step = canStairStep(
      pos,
      { x: dx, y: 0, z: 0 },
      colliders,
      capsule,
      stepHeight,
    );
    if (step.canStep && step.newY > pos.y) {
      pos.x = nextX.x;
      pos.y = step.newY;
    } else {
      const wallNormal: Vec3 = { x: vel.x > 0 ? -1 : 1, y: 0, z: 0 };
      vel = resolveCollision(vel, wallNormal);
    }
  }

  // ── Z axis ──────────────────────────────────────────────────────────────
  const dz = vel.z * dt;
  const nextZ: Vec3 = { x: pos.x, y: pos.y, z: pos.z + dz };
  const collidesZ = colliders.some((c) =>
    capsuleOverlapsAABB(nextZ, capsule, c),
  );

  if (!collidesZ) {
    pos.z = nextZ.z;
  } else {
    const step = canStairStep(
      pos,
      { x: 0, y: 0, z: dz },
      colliders,
      capsule,
      stepHeight,
    );
    if (step.canStep && step.newY > pos.y) {
      pos.z = nextZ.z;
      pos.y = step.newY;
    } else {
      const wallNormal: Vec3 = { x: 0, y: 0, z: vel.z > 0 ? -1 : 1 };
      vel = resolveCollision(vel, wallNormal);
    }
  }

  // ── Y axis (gravity / ground / ceiling snap) ────────────────────────────
  const dy = vel.y * dt;
  const nextY: Vec3 = { x: pos.x, y: pos.y + dy, z: pos.z };
  let landedY: number | null = null;
  let ceilingY: number | null = null;

  for (const c of colliders) {
    if (!capsuleOverlapsAABB(nextY, capsule, c)) continue;
    if (vel.y <= 0 && c.max.y <= pos.y - capsule.height + stepHeight + 0.08) {
      if (landedY === null || c.max.y + capsule.height > landedY) {
        landedY = c.max.y + capsule.height;
      }
    } else if (vel.y > 0 && c.min.y >= pos.y - 0.1) {
      if (ceilingY === null || c.min.y - 0.1 < ceilingY) {
        ceilingY = c.min.y - 0.1;
      }
    } else if (vel.y <= 0) {
      // Fallback: hit collider vertically while falling
      if (landedY === null) landedY = pos.y;
    }
  }

  if (landedY !== null) {
    pos.y = Math.max(pos.y, landedY);
    vel.y = 0;
    onGround = true;
  } else if (ceilingY !== null) {
    pos.y = Math.min(pos.y, ceilingY);
    vel.y = 0;
  } else {
    pos.y = nextY.y;
  }

  // Smooth corner depenetration (prevents snagging inside props/walls)
  for (const c of colliders) {
    // Skip surfaces we are standing directly on
    if (c.max.y <= pos.y - capsule.height + 0.05) continue;
    if (capsuleOverlapsAABB(pos, capsule, c)) {
      pos = depenetrateCapsuleHorizontal(pos, capsule, c);
    }
  }

  // Ground plane check
  if (pos.y <= capsule.height && vel.y <= 0 && position.y <= capsule.height + 0.05 && position.y >= 0) {
    // Preserve callers using eye-level or foot-level coordinates seamlessly
  }
  if (pos.y <= 0) {
    pos.y = 0;
    if (vel.y < 0) vel.y = 0;
    onGround = true;
  }

  // ── Clamp to map boundaries ─────────────────────────────────────────────
  pos.x = clamp(pos.x, MAP_MIN, MAP_MAX);
  pos.y = clamp(pos.y, 0, MAP_MAX);
  pos.z = clamp(pos.z, MAP_MIN, MAP_MAX);

  return { position: pos, velocity: vel, onGround };
}
