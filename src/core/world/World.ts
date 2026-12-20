import {
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
  CHUNK_VOLUME,
} from "../../gpu/gpuLimits";

export type BlockId = (typeof Block)[keyof typeof Block];
export const Block = {
  Air: 0,
  Deepslate: 1,
} as const;

// ! This class will soon be converted into Chunk
export class World {
  // === Chunk Related Data ===
  private readonly blocks = new Uint8Array(CHUNK_VOLUME);

  // === Debug Handles ===
  private chunkGenTime: number = 0;

  constructor(_device?: GPUDevice) {
    const startTimestamp = performance.now();

    this.fillLayer(0, Block.Deepslate);
    this.fillBox(4, 1, 4, 8, 3, 8, Block.Deepslate);
    this.fillBox(6, 1, 8, 8, 2, 10, Block.Deepslate);
    this.fillBox(8, 1, 8, 9, 8, 9, Block.Deepslate);

    this.chunkGenTime = performance.now() - startTimestamp;
  }

  /** Clears the grid back to Air without allocating new memory. */
  clear(): void {
    this.blocks.fill(Block.Air);
  }

  /**
   * Gets the block at the specified position.
   * @param x number
   * @param y number
   * @param z number
   * @returns BlockId
   */
  getBlock(x: number, y: number, z: number): BlockId {
    if (
      x < 0 ||
      x >= CHUNK_SIZE_X ||
      y < 0 ||
      y >= CHUNK_SIZE_Y ||
      z < 0 ||
      z >= CHUNK_SIZE_Z
    ) {
      return Block.Air;
    }

    return this.blocks[(y << 8) | (z << 4) | x]! as BlockId;
  }

  /**
   * Sets the block at the specified position.
   * @param x number
   * @param y number
   * @param z number
   * @param block blockId
   * @returns void: Just places the block in the grid
   */
  setBlock(x: number, y: number, z: number, block: BlockId): void {
    if (
      x < 0 ||
      x >= CHUNK_SIZE_X ||
      y < 0 ||
      y >= CHUNK_SIZE_Y ||
      z < 0 ||
      z >= CHUNK_SIZE_Z
    ) {
      return;
    }

    this.blocks[(y << 8) | (z << 4) | x] = block;
  }

  /**
   * It is same and simple enough so just made a new for no reason, just checks air
   * @param x number
   * @param y number
   * @param z number
   * @returns boolean
   */
  hasBlock(x: number, y: number, z: number): boolean {
    return this.getBlock(x, y, z) !== Block.Air;
  }

  /** Exposes the raw grid */
  getRawBlocks(): Readonly<Uint8Array> {
    return this.blocks;
  }

  // === Shade Helpers ===

  /**
   * Fills a complete y-axis layer with the specified block type.
   * @param y number
   * @param block BlockId
   * @returns void
   */
  fillLayer(y: number, block: BlockId): void {
    if (y < 0 || y >= CHUNK_SIZE_Y) return;
    this.blocks.fill(block, y << 8, (y + 1) << 8);
  }

  /**
   * Fills a box with the specified block type.
   * @param x1 number
   * @param y1 number
   * @param z1 number
   * @param x2 number
   * @param y2 number
   * @param z2 number
   * @param block BlockId
   */
  fillBox(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    block: BlockId,
  ): void {
    for (let y = y1; y < y2; y++) {
      for (let z = z1; z < z2; z++) {
        for (let x = x1; x < x2; x++) {
          this.setBlock(x, y, z, block);
        }
      }
    }
  }

  // === Debug ===
  worldSnapshot() {
    return {
      chunkGenTime: this.chunkGenTime,
    };
  }
}
