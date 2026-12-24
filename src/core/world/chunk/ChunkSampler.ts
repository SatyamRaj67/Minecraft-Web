import { CHUNK_MASK, CHUNK_SHIFT } from "../../../gpu/gpuLimits";
import { Block, ChunkState, type BlockId, type Chunk } from "./Chunk";
import type { BlockSampler } from "../mesher/Mesher";

const CHUNK_SHIFT_2 = CHUNK_SHIFT * 2; // 10 for 32x32x32

export class ChunkSampler implements BlockSampler {
  private minX = 0;
  private minY = 0;
  private minZ = 0;

  private center!: Readonly<Uint8Array>;

  /** Assume a cube around, so the whole dimensions become 3 x 3 x 3 */
  private readonly neighbors: Array<Readonly<Uint8Array> | null> = new Array(
    27,
  ).fill(null);

  bind(
    chunk: Chunk,
    getChunk: (cx: number, cy: number, cz: number) => Chunk | undefined,
  ): this {
    this.minX = chunk.minX;
    this.minY = chunk.minY;
    this.minZ = chunk.minZ;
    this.center = chunk.getRawBlocks();

    let slot = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++, slot++) {
          if (dx === 0 && dy === 0 && dz === 0) {
            this.neighbors[slot] = this.center;
            continue;
          }

          const neighbor = getChunk(
            chunk.cx + dx,
            chunk.cy + dy,
            chunk.cz + dz,
          );
          this.neighbors[slot] =
            neighbor && neighbor.state >= ChunkState.Generated
              ? neighbor.getRawBlocks()
              : null;
        }
      }
    }
    return this;
  }

  getBlock(wx: number, wy: number, wz: number): BlockId {
    const lx = wx - this.minX;
    const ly = wy - this.minY;
    const lz = wz - this.minZ;

    if (((lx | ly | lz) & ~CHUNK_MASK) === 0) {
      return this.center[
        (ly << CHUNK_SHIFT_2) | (lz << CHUNK_SHIFT) | lx
      ]! as BlockId;
    }

    const nx = (lx >> CHUNK_SHIFT) + 1;
    const ny = (ly >> CHUNK_SHIFT) + 1;
    const nz = (lz >> CHUNK_SHIFT) + 1;

    if (nx < 0 || nx > 2 || ny < 0 || ny > 2 || nz < 0 || nz > 2) {
      return Block.Air;
    }

    const blocks = this.neighbors[ny * 9 + nz * 3 + nx];
    if (!blocks) return Block.Air;

    return blocks[
      ((ly & CHUNK_MASK) << CHUNK_SHIFT_2) |
        ((lz & CHUNK_MASK) << CHUNK_SHIFT) |
        (lx & CHUNK_MASK)
    ]! as BlockId;
  }

  hasBlock(wx: number, wy: number, wz: number): boolean {
    return this.getBlock(wx, wy, wz) !== Block.Air;
  }
}
