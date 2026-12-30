/**
 * Reference: https://www.researchgate.net/publication/233899848_Efficient_implementation_of_the_3D-DDA_ray_traversal_algorithm_on_GPU_and_its_application_in_radiation_dose_calculation
 * I am using the reference of the above paper to implement the 3D-DDA algorithm for raycasting in a voxel-based world.
 * They promised a result that is like 1.5x more fast even in the worst case scenario for finding the first voxel hit.
 * The best part is that, they also provided a sample code, which I can implement, though, I had to use a bit of AI to cleanly check if I implemented it correctly.
 */

import type { BlockId } from "./chunk/Chunk";
import type { BlockSampler } from "./mesher/Mesher";

export interface VoxelHit {
  readonly block: readonly [number, number, number];
  readonly place: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
  readonly blockId: BlockId;
  readonly distance: number;
}

export function Raycast(
  sampler: BlockSampler,
  origin: readonly [number, number, number],
  dir: readonly [number, number, number],
  maxDistance: number = 8,
): VoxelHit | null {
  const ox = origin[0];
  const oy = origin[1];
  const oz = origin[2];

  const dx = dir[0];
  const dy = dir[1];
  const dz = dir[2];

  let x = Math.floor(ox);
  let y = Math.floor(oy);
  let z = Math.floor(oz);

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  //   Why not to just use Infinity?
  // Reference: https://stackoverflow.com/questions/8522400/infinity-vs-number-positive-infinity
  // As per the stack overflow, Infinity is like a variable, and you can just say Infinity = 123, and when you console .log it, it will show 123, whereas it's not the same with Number. POSITIVE_INFINITY!!

  // DON'T ASK WHY THERE IS MATH.ABS? IDK, THE ORIGINAL DIDN'T HAVE IT...
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Number.POSITIVE_INFINITY;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Number.POSITIVE_INFINITY;
  const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Number.POSITIVE_INFINITY;

  let tMaxX =
    dx > 0
      ? (x + 1 - ox) * tDeltaX
      : dx < 0
        ? (ox - x) * tDeltaX
        : Number.POSITIVE_INFINITY;

  let tMaxY =
    dy > 0
      ? (y + 1 - oy) * tDeltaY
      : dy < 0
        ? (oy - y) * tDeltaY
        : Number.POSITIVE_INFINITY;

  let tMaxZ =
    dz > 0
      ? (z + 1 - oz) * tDeltaZ
      : dz < 0
        ? (oz - z) * tDeltaZ
        : Number.POSITIVE_INFINITY;

  let t = 0;
  let nx = 0;
  let ny = 0;
  let nz = 0;

  while (t <= maxDistance) {
    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        t = tMaxX;
        if (t > maxDistance) break;
        x += stepX;
        tMaxX += tDeltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else {
        t = tMaxZ;
        if (t > maxDistance) break;
        z += stepZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    } else {
      if (tMaxY < tMaxZ) {
        t = tMaxY;
        if (t > maxDistance) break;
        y += stepY;
        tMaxY += tDeltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        t = tMaxZ;
        if (t > maxDistance) break;
        z += stepZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }

    const blockId = sampler.getBlock(x, y, z);
    if (blockId !== 0) {
      return {
        block: [x, y, z],
        place: [x + nx, y + ny, z + nz],
        normal: [nx, ny, nz],
        blockId,
        distance: t,
      };
    }
  }

  return null;
}
