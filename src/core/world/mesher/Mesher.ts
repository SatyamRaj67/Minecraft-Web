import type { BlockId, Chunk } from "../Chunk";

export interface BlockSampler {
  getBlock(x: number, y: number, z: number): BlockId;
  hasBlock(x: number, y: number, z: number): boolean;
}

export interface MeshData {
  vertices: ArrayBuffer;
  indices: Uint32Array;
  wireframeIndices: Uint32Array;
}

/**
 * Decoupling the chunk so we can work on web Workers.
 */

export interface MeshableChunk {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;

  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;

  readonly isEmpty: boolean;

  getRawBlocks(): Readonly<Uint8Array>;
}

export interface Mesher {
  readonly name: string;
  mesh(chunk: MeshableChunk, sampler: BlockSampler): MeshData;
}
