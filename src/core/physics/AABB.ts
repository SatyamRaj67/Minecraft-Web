export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/**
 * Just creates an AABB with these simple parameters
 * @param x CenterX
 * @param y CenterY
 * @param z CenterZ
 * @param width width
 * @param height height
 * @returns AABB
 */
export function createAABBCuboid(
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
): AABB {
  const halfW = width * 0.5;

  return {
    minX: x - halfW,
    minY: y,
    minZ: z - halfW,
    maxX: x + halfW,
    maxY: y + height,
    maxZ: z + halfW,
  };
}

/**
 * Creates a 1x1x1 AABB Block
 * @param bx Block X
 * @param by Block Y
 * @param bz Block Z
 */
export function createAABBBlock(bx: number, by: number, bz: number): AABB {
  return {
    minX: bx,
    minY: by,
    minZ: bz,
    maxX: bx + 1,
    maxY: by + 1,
    maxZ: bz + 1,
  };
}

/**
 * Tests for collisions
 * @param a First AABB
 * @param b Second AABB
 * @returns if coolides
 */
export function testAABB(a: AABB, b: AABB): boolean {
  return (
    a.minX < b.maxX &&
    a.maxX > b.minX &&
    a.minY < b.maxY &&
    a.maxY > b.minY &&
    a.minZ < b.maxZ &&
    a.maxZ > b.minZ
  );
}
