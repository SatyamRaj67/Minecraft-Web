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

export interface Mesher {
  readonly name: string;
  mesh(chunk: Chunk, sampler: BlockSampler): MeshData;
}
