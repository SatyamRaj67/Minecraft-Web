import { Block, type BlockId } from "../world/chunk/Chunk";
import type { BlockSampler } from "../world/mesher/Mesher";
import { createAABBCuboid, type AABB } from "./AABB";
import type { PhysicsBody } from "./PhysicsBody";

export interface CollisionWorld extends BlockSampler {
  isChunkGenerated(wx: number, wy: number, wz: number): boolean;
}

const EPS = 1e-4;

export class VoxelPhysics {
  private readonly world: CollisionWorld;
  private readonly gravity: [number, number, number];
  // maxSubstep is the maximum time step for each physics substep.
  // This is used to prevent tunneling through blocks.
  private readonly maxSubstep: number;
  private readonly isSolid: (blockId: BlockId) => boolean;

  constructor(world: CollisionWorld) {
    this.world = world;
    this.maxSubstep = 1.0 / 60.0; // 60 FPS

    this.gravity = [0, -32.0, 0];
    this.isSolid = (blockId) => blockId !== Block.Air;
  }

  step(body: PhysicsBody, dt: number): void {
    if (dt <= 0) return;

    if (!body.noclip && !this.isAreaReady(body)) {
      body.velocity[0] = 0;
      body.velocity[1] = 0;
      body.velocity[2] = 0;
      return;
    }

    const steps = Math.max(1, Math.ceil(dt / this.maxSubstep));
    const subDt = dt / steps;

    for (let i = 0; i < steps; i++) {
      this.substep(body, subDt);
    }
  }

  //   === Private Helpers ===
  private substep(body: PhysicsBody, dt: number): void {
    if (body.useGravity) {
      body.velocity[0] += this.gravity[0] * dt;
      body.velocity[1] += this.gravity[1] * dt;
      body.velocity[2] += this.gravity[2] * dt;
    }

    let dx = body.velocity[0] * dt;
    let dy = body.velocity[1] * dt;
    let dz = body.velocity[2] * dt;

    if (body.noclip) {
      body.position[0] += dx;
      body.position[1] += dy;
      body.position[2] += dz;
      body.grounded = false;
      return;
    }

    const box = createAABBCuboid(
      body.position[0],
      body.position[1],
      body.position[2],
      body.width,
      body.height,
    );

    // Resolve Y
    const resolvedY = this.clipY(box, dy);
    body.position[1] += resolvedY;
    box.minY += resolvedY;
    box.maxY += resolvedY;

    if (resolvedY !== dy) {
      body.grounded = dy < 0;
      body.velocity[1] = 0;
    } else if (dy !== 0) {
      body.grounded = false;
    }

    // Resolve X
    const safeDx =
      body.grounded && body.preventEdgeFall ? this.clampLedgeX(box, dx) : dx;
    const resolvedX = this.clipX(box, safeDx);
    body.position[0] += resolvedX;
    box.minX += resolvedX;
    box.maxX += resolvedX;

    if (resolvedX !== dx) {
      body.velocity[0] = 0;
    }

    // Resolve Z
    const safeDz =
      body.grounded && body.preventEdgeFall ? this.clampLedgeZ(box, dz) : dz;
    const resolvedZ = this.clipZ(box, safeDz);
    body.position[2] += resolvedZ;
    box.minZ += resolvedZ;
    box.maxZ += resolvedZ;

    if (resolvedZ !== dz) {
      body.velocity[2] = 0;
    }
  }

  //   === Clipping Helpers ===
  private clipY(box: AABB, dy: number): number {
    if (dy === 0) return 0;

    const x0 = Math.floor(box.minX + EPS);
    const x1 = Math.floor(box.maxX - EPS);
    const z0 = Math.floor(box.minZ + EPS);
    const z1 = Math.floor(box.maxZ - EPS);

    const y0 = dy > 0 ? Math.floor(box.maxY - EPS) : Math.floor(box.minY + dy);
    const y1 = dy > 0 ? Math.floor(box.maxY + dy) : Math.floor(box.minY + EPS);

    let allowed = dy;

    for (let by = y0; by <= y1; by++) {
      for (let bz = z0; bz <= z1; bz++) {
        for (let bx = x0; bx <= x1; bx++) {
          if (!this.isSolid(this.world.getBlock(bx, by, bz))) continue;

          if (dy > 0 && by >= box.maxY - EPS) {
            const dist = by - box.maxY;
            if (dist < allowed) allowed = dist;
          } else if (dy < 0 && by + 1 <= box.minY + EPS) {
            const dist = by + 1 - box.minY;
            if (dist > allowed) allowed = dist;
          }
        }
      }
    }

    return allowed;
  }

  private clipX(box: AABB, dx: number): number {
    if (dx === 0) return 0;

    const y0 = Math.floor(box.minY + EPS);
    const y1 = Math.floor(box.maxY - EPS);
    const z0 = Math.floor(box.minZ + EPS);
    const z1 = Math.floor(box.maxZ - EPS);

    const x0 = dx > 0 ? Math.floor(box.maxX - EPS) : Math.floor(box.minX + dx);
    const x1 = dx > 0 ? Math.floor(box.maxX + dx) : Math.floor(box.minX + EPS);

    let allowed = dx;

    for (let by = y0; by <= y1; by++) {
      for (let bz = z0; bz <= z1; bz++) {
        for (let bx = x0; bx <= x1; bx++) {
          if (!this.isSolid(this.world.getBlock(bx, by, bz))) continue;

          if (dx > 0 && bx >= box.maxX - EPS) {
            const dist = bx - box.maxX;
            if (dist < allowed) allowed = dist;
          } else if (dx < 0 && bx + 1 <= box.minX + EPS) {
            const dist = bx + 1 - box.minX;
            if (dist > allowed) allowed = dist;
          }
        }
      }
    }

    return allowed;
  }

  private clipZ(box: AABB, dz: number): number {
    if (dz === 0) return 0;

    const x0 = Math.floor(box.minX + EPS);
    const x1 = Math.floor(box.maxX - EPS);
    const y0 = Math.floor(box.minY + EPS);
    const y1 = Math.floor(box.maxY - EPS);

    const z0 = dz > 0 ? Math.floor(box.maxZ - EPS) : Math.floor(box.minZ + dz);
    const z1 = dz > 0 ? Math.floor(box.maxZ + dz) : Math.floor(box.minZ + EPS);

    let allowed = dz;

    for (let by = y0; by <= y1; by++) {
      for (let bz = z0; bz <= z1; bz++) {
        for (let bx = x0; bx <= x1; bx++) {
          if (!this.isSolid(this.world.getBlock(bx, by, bz))) continue;

          if (dz > 0 && bz >= box.maxZ - EPS) {
            const dist = bz - box.maxZ;
            if (dist < allowed) allowed = dist;
          } else if (dz < 0 && bz + 1 <= box.minZ + EPS) {
            const dist = bz + 1 - box.minZ;
            if (dist > allowed) allowed = dist;
          }
        }
      }
    }

    return allowed;
  }

  private hasSupport(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    feetY: number,
  ): boolean {
    const by = Math.floor(feetY - 0.05);
    const x0 = Math.floor(minX + EPS);
    const x1 = Math.floor(maxX - EPS);
    const z0 = Math.floor(minZ + EPS);
    const z1 = Math.floor(maxZ - EPS);

    for (let bz = z0; bz <= z1; bz++) {
      for (let bx = x0; bx <= x1; bx++) {
        if (this.isSolid(this.world.getBlock(bx, by, bz))) return true;
      }
    }
    return false;
  }

  private clampLedgeX(box: AABB, dx: number): number {
    if (dx === 0) return 0;
    if (
      this.hasSupport(
        box.minX + dx,
        box.maxX + dx,
        box.minZ,
        box.maxZ,
        box.minY,
      )
    ) {
      return dx;
    }

    const by = Math.floor(box.minY - EPS);
    const x0 = Math.floor(box.minX + EPS);
    const x1 = Math.floor(box.maxX - EPS);
    const z0 = Math.floor(box.minZ + EPS);
    const z1 = Math.floor(box.maxZ - EPS);

    let found = false;
    let bound = dx > 0 ? -Infinity : Infinity;

    for (let bz = z0; bz <= z1; bz++) {
      for (let bx = x0; bx <= x1; bx++) {
        if (!this.isSolid(this.world.getBlock(bx, by, bz))) continue;
        found = true;
        if (dx > 0) bound = Math.max(bound, bx + 1);
        else bound = Math.min(bound, bx);
      }
    }

    if (!found) return 0;
    return dx > 0
      ? Math.min(dx, Math.max(0, bound - EPS - box.minX))
      : Math.max(dx, Math.min(0, bound + EPS - box.maxX));
  }

  private clampLedgeZ(box: AABB, dz: number): number {
    if (dz === 0) return 0;
    if (
      this.hasSupport(
        box.minX,
        box.maxX,
        box.minZ + dz,
        box.maxZ + dz,
        box.minY,
      )
    ) {
      return dz;
    }

    const by = Math.floor(box.minY - EPS);
    const x0 = Math.floor(box.minX + EPS);
    const x1 = Math.floor(box.maxX - EPS);
    const z0 = Math.floor(box.minZ + EPS);
    const z1 = Math.floor(box.maxZ - EPS);

    let found = false;
    let bound = dz > 0 ? -Infinity : Infinity;

    for (let bz = z0; bz <= z1; bz++) {
      for (let bx = x0; bx <= x1; bx++) {
        if (!this.isSolid(this.world.getBlock(bx, by, bz))) continue;
        found = true;
        if (dz > 0) bound = Math.max(bound, bz + 1);
        else bound = Math.min(bound, bz);
      }
    }

    if (!found) return 0;
    return dz > 0
      ? Math.min(dz, Math.max(0, bound - EPS - box.minZ))
      : Math.max(dz, Math.min(0, bound + EPS - box.maxZ));
  }

  // Check's the area is already generated or not.
  private isAreaReady(body: PhysicsBody): boolean {
    const px = body.position[0];
    const py = body.position[1];
    const pz = body.position[2];

    return (
      this.world.isChunkGenerated(px, py, pz) &&
      this.world.isChunkGenerated(px, py - 1, pz)
    );
  }
}
