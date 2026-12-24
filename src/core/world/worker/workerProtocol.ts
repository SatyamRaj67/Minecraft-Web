import { CHUNK_SIZE } from "../../../gpu/gpuLimits";
import { Block, type BlockId } from "../chunk/Chunk";
import type { BlockSampler, MeshableChunk } from "../mesher/Mesher";

export const PADDED_SIZE = CHUNK_SIZE + 2; //34
export const PADDED_AREA = PADDED_SIZE * PADDED_SIZE; // 1156
export const PADDED_VOLUME = PADDED_AREA * PADDED_SIZE;

export type WorkerRequest =
  | {
      type: "generate";
      key: string;
      cx: number;
      cy: number;
      cz: number;
    }
  | {
      type: "mesh";
      key: string;
      cx: number;
      cy: number;
      cz: number;
      version: number;
      mesherName: string;
      blocks: Uint8Array;
    };

export type WorkerResponse =
  | {
      type: "generated";
      key: string;
      blocks: Uint8Array | null;
      solidCount: number;
      durationMs: number;
    }
  | {
      type: "meshed";
      key: string;
      version: number;
      vertices: ArrayBuffer;
      indices: Uint32Array;
      wireframeIndices: Uint32Array;
      durationMs: number;
    };

export function packBlocks(
  chunk: MeshableChunk,
  sampler: BlockSampler,
): Uint8Array {
  const padded = new Uint8Array(PADDED_VOLUME);

  const raw = chunk.getRawBlocks();
  const { minX, minY, minZ } = chunk;

  // Top & bottom outer slices (py = 0 and py = 33)
  for (const py of [0, PADDED_SIZE - 1]) {
    const wy = minY + py - 1;
    const yBase = py * PADDED_AREA;
    for (let pz = 0; pz < PADDED_SIZE; pz++) {
      const wz = minZ + pz - 1;
      const rowBase = yBase + pz * PADDED_SIZE;
      for (let px = 0; px < PADDED_SIZE; px++) {
        padded[rowBase + px] = sampler.getBlock(minX + px - 1, wy, wz);
      }
    }
  }

  // Interior Y slices (py = 1..32)
  for (let y = 0; y < CHUNK_SIZE; y++) {
    const wy = minY + y;
    const yBase = (y + 1) * PADDED_AREA;

    // Front & back outer rows (pz = 0 and pz = 33)
    for (const pz of [0, PADDED_SIZE - 1]) {
      const wz = minZ + pz - 1;
      const rowBase = yBase + pz * PADDED_SIZE;
      for (let px = 0; px < PADDED_SIZE; px++) {
        padded[rowBase + px] = sampler.getBlock(minX + px - 1, wy, wz);
      }
    }

    // Interior Z rows: copy 32-byte center strip + 2 side border voxels
    for (let z = 0; z < CHUNK_SIZE; z++) {
      const wz = minZ + z;
      const rowBase = yBase + (z + 1) * PADDED_SIZE;

      padded[rowBase] = sampler.getBlock(minX - 1, wy, wz);
      padded[rowBase + CHUNK_SIZE + 1] = sampler.getBlock(
        minX + CHUNK_SIZE,
        wy,
        wz,
      );

      const src = (y << 10) | (z << 5);
      padded.set(raw.subarray(src, src + CHUNK_SIZE), rowBase + 1);
    }
  }

  return padded;
}

export class ChunkSampler implements BlockSampler {
  private minX = 0;
  private minY = 0;
  private minZ = 0;
  private padded!: Uint8Array;

  bind(minX: number, minY: number, minZ: number, padded: Uint8Array): this {
    this.minX = minX;
    this.minY = minY;
    this.minZ = minZ;
    this.padded = padded;
    return this;
  }

  getBlock(wx: number, wy: number, wz: number): BlockId {
    const px = wx - this.minX + 1;
    const py = wy - this.minY + 1;
    const pz = wz - this.minZ + 1;

    if (
      px < 0 ||
      px >= PADDED_SIZE ||
      py < 0 ||
      py >= PADDED_SIZE ||
      pz < 0 ||
      pz >= PADDED_SIZE
    ) {
      return Block.Air;
    }

    return this.padded[py * PADDED_AREA + pz * PADDED_SIZE + px]! as BlockId;
  }

  hasBlock(wx: number, wy: number, wz: number): boolean {
    return this.getBlock(wx, wy, wz) !== Block.Air;
  }
}
