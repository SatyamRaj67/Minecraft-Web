import type { BlockId, Chunk } from "./chunk/Chunk";
import { ChunkManager, type ChunkManagerConfig } from "./chunk/ChunkManager";
import { BinaryGreedyMesher } from "./mesher/BinaryGreedyMesher";
import type { BlockSampler, Mesher } from "./mesher/Mesher";

export class World implements BlockSampler {
  readonly chunks: ChunkManager;

  constructor(
    device: GPUDevice,
    mesher: Mesher = new BinaryGreedyMesher(),
    config?: ChunkManagerConfig,
  ) {
    this.chunks = new ChunkManager(device, mesher, config);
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
    return this.chunks.setBlock(wx, wy, wz, blockId);
  }

  getRenderableChunks(): readonly Chunk[] {
    return this.chunks.getRenderableChunks();
  }

  isChunkGenerated(wx: number, wy: number, wz: number): boolean {
    return this.chunks.isChunkGenerated(wx, wy, wz);
  }

  destroy(): void {
    this.chunks.destroy();
  }
}
