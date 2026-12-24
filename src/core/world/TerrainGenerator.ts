import { CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z } from "../../gpu/gpuLimits";
import { Block } from "./chunk/Chunk";

export interface ChunkData {
  blocks: Uint8Array | null;
  solidCount: number;
}

export class TerrainGenerator {
  generate(
    cx: number, 
    cy: number, 
    cz: number
  ): ChunkData {
    const baseY = cy * CHUNK_SIZE_Y;

    // Fast path: whole chunk is above the flat test surface
    if (baseY >= 16) {
      return { blocks: null, solidCount: 0 };
    }

    const blocks = new Uint8Array(CHUNK_SIZE_X * CHUNK_SIZE_Y * CHUNK_SIZE_Z);
    let solidCount = 0;

    for (let y = 0; y < CHUNK_SIZE_Y; y++) {
      const wy = baseY + y;
      if (wy < 0 || wy >= 16) continue;

      for (let z = 0; z < CHUNK_SIZE_Z; z++) {
        for (let x = 0; x < CHUNK_SIZE_X; x++) {
          const idx = (y << 10) | (z << 5) | x;
          blocks[idx] = Block.Deepslate;
          solidCount++;
        }
      }
    }

    return {
      blocks: solidCount > 0 ? blocks : null,
      solidCount,
    };
  }
}
