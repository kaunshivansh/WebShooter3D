import * as THREE from 'three';

export interface Collider {
  min: THREE.Vector3;
  max: THREE.Vector3;
}

export class PhysicsSystem {
  private tempBox = new THREE.Box3();
  private playerBox = new THREE.Box3();
  
  // AAA Movement Constants
  public gravity = 28;
  public friction = 8.5; // High friction for snappy tactical stops (counter-strafing)
  public airFriction = 0.5;
  public maxSpeed = 250; // Base speed, scaled by weapon

  constructor(public colliders: Collider[]) {}

  public updatePlayerPhysics(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    dt: number,
    isGrounded: boolean,
    moveDir: THREE.Vector3, // Normalized movement intention
    speedScale: number
  ): { onGround: boolean } {
    
    // Apply Gravity
    vel.y -= this.gravity * dt;

    // Movement Physics (Source-engine style)
    const currentSpeed = Math.hypot(vel.x, vel.z);
    
    // Apply Friction (Ground only)
    if (isGrounded) {
      const drop = currentSpeed * this.friction * dt;
      const multiplier = Math.max(0, currentSpeed - drop) / (currentSpeed || 1);
      vel.x *= multiplier;
      vel.z *= multiplier;
    } else {
      // Air drag
      vel.x *= (1 - this.airFriction * dt);
      vel.z *= (1 - this.airFriction * dt);
    }

    // Source-engine wishdir acceleration (preserves snappy air-strafe & counter-strafe feel)
    const wishSpeed = this.maxSpeed * speedScale * 0.01;
    const wishLen = Math.hypot(moveDir.x, moveDir.z);
    if (wishLen > 1e-4) {
      const wx = moveDir.x / wishLen;
      const wz = moveDir.z / wishLen;
      const currentDot = vel.x * wx + vel.z * wz;
      const cappedWish = isGrounded ? wishSpeed : Math.min(wishSpeed, 2.2);
      const addSpeed = cappedWish - currentDot;
      if (addSpeed > 0) {
        const accel = isGrounded ? 14 : 6;
        const accelSpeed = Math.min(addSpeed, accel * wishSpeed * dt);
        vel.x += wx * accelSpeed;
        vel.z += wz * accelSpeed;
      }
    }

    // Clamp horizontal speed smoothly
    const newSpeed = Math.hypot(vel.x, vel.z);
    if (newSpeed > wishSpeed && isGrounded) {
      vel.x = (vel.x / newSpeed) * wishSpeed;
      vel.z = (vel.z / newSpeed) * wishSpeed;
    }

    // Attempt Move with circle-vs-AABB depenetration on X/Z and floor/ceiling snap on Y
    pos.x += vel.x * dt;
    this.resolveCollisions(pos, vel, 'x');

    pos.z += vel.z * dt;
    this.resolveCollisions(pos, vel, 'z');

    pos.y += vel.y * dt;
    const hitGround = this.resolveCollisions(pos, vel, 'y');

    return { onGround: hitGround && vel.y <= 0 };
  }

  private resolveCollisions(pos: THREE.Vector3, vel: THREE.Vector3, axis: 'x' | 'y' | 'z'): boolean {
    const r = 0.34;
    const h = 1.62;
    const stepAllowance = 0.22;
    let collided = false;

    for (const c of this.colliders) {
      this.tempBox.min.copy(c.min);
      this.tempBox.max.copy(c.max);
      this.playerBox.min.set(pos.x - r, pos.y - h, pos.z - r);
      this.playerBox.max.set(pos.x + r, pos.y + 0.08, pos.z + r);

      if (!this.playerBox.intersectsBox(this.tempBox)) continue;

      if (axis === 'y') {
        collided = true;
        if (vel.y <= 0) {
          pos.y = c.max.y + h;
        } else if (vel.y > 0) {
          pos.y = c.min.y - 0.08;
        }
        vel.y = 0;
      } else {
        // Automatic low-curb / stair step-up
        const rise = c.max.y - (pos.y - h);
        if (rise > 0 && rise <= stepAllowance) {
          pos.y = c.max.y + h;
          continue;
        }
        // Circle vs AABB horizontal pushout
        const closestX = Math.max(c.min.x, Math.min(pos.x, c.max.x));
        const closestZ = Math.max(c.min.z, Math.min(pos.z, c.max.z));
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < r * r) {
          collided = true;
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const push = r - dist;
            pos.x += (dx / dist) * push;
            pos.z += (dz / dist) * push;
            const nx = dx / dist, nz = dz / dist;
            const vn = vel.x * nx + vel.z * nz;
            if (vn < 0) {
              vel.x -= nx * vn;
              vel.z -= nz * vn;
            }
          } else if (axis === 'x') {
            if (vel.x > 0) pos.x = c.min.x - r;
            else if (vel.x < 0) pos.x = c.max.x + r;
            vel.x = 0;
          } else {
            if (vel.z > 0) pos.z = c.min.z - r;
            else if (vel.z < 0) pos.z = c.max.z + r;
            vel.z = 0;
          }
        }
      }
    }
    return collided;
  }
}
