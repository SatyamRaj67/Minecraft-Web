import type { BlockId, Chunk } from "./Chunk";
import { ChunkManager } from "./ChunkManager";
import type { BlockSampler } from "./mesher/Mesher";
import { NaiveMesher } from "./mesher/NaiveMesher";

export class World implements BlockSampler {
  readonly chunks: ChunkManager;

  constructor(device: GPUDevice, mesher = new NaiveMesher()) {
    this.chunks = new ChunkManager(device, mesher);
  }

  update(playerPos: readonly [number, number, number]): void {
    this.chunks.update(playerPos);
  }

  getBlock(wx: number, wy: number, wz: number): BlockId {
    return this.chunks.getBlock(wx, wy, wz);
  }

  hasBlock(wx: number, wy: number, wz: number): boolean {
    return this.chunks.hasBlock(wx, wy, wz);
  }

  setBlock(wx: number, wy: number, wz: number, blockId: BlockId): boolean {
    return this.chunks.setBlock(wx, wy, wz, blockId)
  }

  getRenderableChunks(): readonly Chunk[] {
    return this.chunks.getRenderableChunks();
  }

  destroy(): void {
    this.chunks.destroy();
  }
}
