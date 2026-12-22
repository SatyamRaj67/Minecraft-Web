import { CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z } from "../../gpu/gpuLimits";
import { Block, type Chunk } from "./Chunk";

export class TerrainGenerator {
  generate(chunk: Chunk): void {
    const blocks = chunk.getMutableBlocks();
    const baseY = chunk.cy * CHUNK_SIZE_Y;

    // Fast path: whole chunk is above the flat test surface
    if (baseY >= 16) {
      chunk.recountSolid();
      return;
    }

    for (let y = 0; y < CHUNK_SIZE_Y; y++) {
      const wy = baseY + y;
      if (wy < 0 || wy >= 16) continue;

      for (let z = 0; z < CHUNK_SIZE_Z; z++) {
        for (let x = 0; x < CHUNK_SIZE_X; x++) {
          const idx = (y << 10) | (z << 5) | x;
          blocks[idx] = Block.Deepslate;
        }
      }
    }

    chunk.recountSolid();
  }
}
