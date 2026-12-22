import {
  CHUNK_AREA,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
  CHUNK_VOLUME,
} from "../../gpu/gpuLimits";
import type { MeshData } from "./mesher/Mesher";

export type BlockId = (typeof Block)[keyof typeof Block];
export const Block = {
  Air: 0,
  Deepslate: 1,
} as const;

export const ChunkState = {
  Empty: 0,
  Generated: 1,
  Ready: 2,
} as const;
export type ChunkState = (typeof ChunkState)[keyof typeof ChunkState];

export interface ChunkGpuMesh {
  vertexBuffer: GPUBuffer;
  indexBuffer: GPUBuffer;
  wireframeIndexBuffer: GPUBuffer;
  vramBytes: number;
}

export class Chunk {
  // === Chunk Related Data ===
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly key: string;

  /** World-space AABB for frustum culling */
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;

  state: ChunkState = ChunkState.Empty;
  dirty: boolean = false;

  gpuMesh: ChunkGpuMesh | null = null;

  private readonly blocks = new Uint8Array(CHUNK_VOLUME);
  private solidCount = 0;

  constructor(cx: number, cy: number, cz: number, key: string) {
    this.cx = cx;
    this.cy = cy;
    this.cz = cz;
    this.key = key;

    this.minX = cx * CHUNK_SIZE_X;
    this.minY = cy * CHUNK_SIZE_Y;
    this.minZ = cz * CHUNK_SIZE_Z;
    this.maxX = this.minX + CHUNK_SIZE_X;
    this.maxY = this.minY + CHUNK_SIZE_Y;
    this.maxZ = this.minZ + CHUNK_SIZE_Z;

    // const startTimestamp = performance.now();

    // this.fillLayer(0, Block.Deepslate);
    // this.fillBox(4, 1, 4, 8, 3, 8, Block.Deepslate);
    // this.fillBox(6, 1, 8, 8, 2, 10, Block.Deepslate);
    // this.fillBox(8, 1, 8, 9, 8, 9, Block.Deepslate);

    // this.chunkGenTime = performance.now() - startTimestamp;
  }

  /** Clears the grid back to Air without allocating new memory. */
  clear(): void {
    this.blocks.fill(Block.Air);
    this.solidCount = 0;
  }

  get isEmpty(): boolean {
    return this.solidCount === 0;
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

    return this.blocks[(y << 10) | (z << 5) | x]! as BlockId;
  }

  /**
   * Sets the block at the specified position.
   * @param x number
   * @param y number
   * @param z number
   * @param block blockId
   * @returns boolean: True if the block was set, false otherwise
   */
  setBlock(x: number, y: number, z: number, block: BlockId): boolean {
    if (
      x < 0 ||
      x >= CHUNK_SIZE_X ||
      y < 0 ||
      y >= CHUNK_SIZE_Y ||
      z < 0 ||
      z >= CHUNK_SIZE_Z
    ) {
      return false;
    }

    const idx = (y << 10) | (z << 5) | x;
    const prev = this.blocks[idx]!;
    if (prev === block) return false;

    if (prev === Block.Air && block !== Block.Air) this.solidCount++;
    else if (prev !== Block.Air && block === Block.Air) this.solidCount--;

    this.blocks[idx] = block;
    return true;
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

  getMutableBlocks(): Uint8Array {
    return this.blocks;
  }

  recountSolid(): void {
    let count = 0;
    for (let i = 0; i < CHUNK_VOLUME; i++) {
      if (this.blocks[i]! !== Block.Air) count++;
    }
    this.solidCount = count;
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
    this.blocks.fill(block, y * CHUNK_AREA, (y + 1) * CHUNK_AREA);
    this.recountSolid();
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

  // === GPU Helpers ===
  uploadMesh(device: GPUDevice, data: MeshData): void {
    this.destroyMesh();

    if (data.indices.length === 0) return;

    const vertexBuffer = device.createBuffer({
      size: data.vertices.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      label: `Chunk ${this.key} VB`,
    });
    device.queue.writeBuffer(vertexBuffer, 0, data.vertices);

    const indexBuffer = device.createBuffer({
      size: data.indices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      label: `Chunk ${this.key} IB`,
    });
    device.queue.writeBuffer(indexBuffer, 0, data.indices);

    const wireframeIndexBuffer = device.createBuffer({
      size: data.wireframeIndices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      label: `Chunk ${this.key} Wireframe IB`,
    });
    device.queue.writeBuffer(wireframeIndexBuffer, 0, data.wireframeIndices);

    this.gpuMesh = {
      vertexBuffer,
      indexBuffer,
      wireframeIndexBuffer,
      vramBytes:
        vertexBuffer.size + indexBuffer.size + wireframeIndexBuffer.size,
    };
  }

  destroyMesh(): void {
    if (!this.gpuMesh) return;
    this.gpuMesh.vertexBuffer.destroy();
    this.gpuMesh.indexBuffer.destroy();
    this.gpuMesh.wireframeIndexBuffer.destroy();
    this.gpuMesh = null;
  }
}
