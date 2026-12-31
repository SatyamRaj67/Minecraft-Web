const EMA_ALPHA = 0.15;

import { FrameStats } from "../../../debug/stats/FrameStats";
import {
  CHUNK_MASK,
  CHUNK_SHIFT,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
} from "../../../gpu/gpuLimits";
import { globalBus } from "../../events/EventBus";
import { Block, Chunk, ChunkState, type BlockId } from "./Chunk";
import { ChunkSampler } from "./ChunkSampler";
import type { BlockSampler, Mesher } from "../mesher/Mesher";
import { WorldWorkerPool } from "../worker/worldWorkerPool";
import { packBlocks } from "../worker/workerProtocol";

export interface MesherBenchResult {
  name: string;
  chunks: number;
  totalMs: number;
  avgMs: number;
  triangles: number;
  vramBytes: number;
}

export interface ChunkManagerConfig {
  renderDistance?: number | undefined;
  frameBudgetMs?: number | undefined;
}

export function chunkKey(cx: number, cy: number, cz: number): string {
  return `${cx},${cy},${cz}`;
}

export class ChunkManager implements BlockSampler {
  private readonly device: GPUDevice;
  private mesher: Mesher;

  private readonly workerPool = new WorldWorkerPool();

  private readonly chunks: Map<string, Chunk> = new Map();
  private renderableList: Chunk[] = [];
  private renderableDirty = true;

  private readonly chunkSampler = new ChunkSampler();
  private readonly getChunkByCoords = (
    cx: number,
    cy: number,
    cz: number,
  ): Chunk | undefined => {
    if (cy < this.minChunkY) return undefined;
    return this.chunks.get(chunkKey(cx, cy, cz));
  };

  renderDistance: number;
  readonly minChunkY: number;

  private lastPlayerCX = Number.NaN;
  private lastPlayerCY = Number.NaN;
  private lastPlayerCZ = Number.NaN;

  private lastMeshMs = 0;
  private avgMeshMs = 0;

  constructor(device: GPUDevice, mesher: Mesher, config?: ChunkManagerConfig) {
    this.device = device;
    this.mesher = mesher;
    this.renderDistance = config?.renderDistance ?? 3;
    this.minChunkY = 0;
  }

  // === Mesher Functions ===
  getMesherName(): string {
    return this.mesher.name;
  }

  setMesher(mesher: Mesher): void {
    if (this.mesher == mesher) return;
    this.mesher = mesher;
    this.avgMeshMs = 0;
    this.lastMeshMs = 0;

    this.remeshAll();
  }

  // === Configuration Functions ===
  setConfig(config: ChunkManagerConfig): void {
    const previousRenderDistance = this.renderDistance;

    if (config.renderDistance !== undefined) {
      this.renderDistance = config.renderDistance;
    }

    // Stop Updating each time
    if (
      this.renderDistance !== previousRenderDistance &&
      !Number.isNaN(this.lastPlayerCX)
    ) {
      this.syncChunks(this.lastPlayerCX, this.lastPlayerCY, this.lastPlayerCZ);
    }
  }

  // === BlockSampler ===
  getBlock(wx: number, wy: number, wz: number): BlockId {
    const cx = wx >> CHUNK_SHIFT;
    const cy = wy >> CHUNK_SHIFT;
    const cz = wz >> CHUNK_SHIFT;

    if (cy < this.minChunkY) return 0;

    const chunk = this.chunks.get(chunkKey(cx, cy, cz));
    if (!chunk || chunk.state < ChunkState.Generated) return Block.Air;

    return chunk.getBlock(wx & CHUNK_MASK, wy & CHUNK_MASK, wz & CHUNK_MASK);
  }

  hasBlock(wx: number, wy: number, wz: number): boolean {
    return this.getBlock(wx, wy, wz) !== Block.Air;
  }

  setBlock(wx: number, wy: number, wz: number, blockId: BlockId): boolean {
    const cx = wx >> CHUNK_SHIFT;
    const cy = wy >> CHUNK_SHIFT;
    const cz = wz >> CHUNK_SHIFT;

    if (cy < this.minChunkY) return false;

    const chunk = this.chunks.get(chunkKey(cx, cy, cz));
    if (!chunk || chunk.state < ChunkState.Generated) return false;

    const lx = wx & CHUNK_MASK;
    const ly = wy & CHUNK_MASK;
    const lz = wz & CHUNK_MASK;

    if (!chunk.setBlock(lx, ly, lz, blockId)) return false;

    chunk.dirty = true;
    chunk.version++;

    // Mark neighboring chunks as dirty if the block is on the edge
    const dxMin = lx === 0 ? -1 : 0;
    const dxMax = lx === CHUNK_MASK ? 1 : 0;
    const dyMin = ly === 0 ? -1 : 0;
    const dyMax = ly === CHUNK_MASK ? 1 : 0;
    const dzMin = lz === 0 ? -1 : 0;
    const dzMax = lz === CHUNK_MASK ? 1 : 0;

    for (let dy = dyMin; dy <= dyMax; dy++) {
      for (let dz = dzMin; dz <= dzMax; dz++) {
        for (let dx = dxMin; dx <= dxMax; dx++) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          const neighbor = this.chunks.get(chunkKey(cx + dx, cy + dy, cz + dz));
          if (neighbor && neighbor.state === ChunkState.Ready) {
            neighbor.dirty = true;
            neighbor.version++;
          }
        }
      }
    }

    globalBus.emit("world:blockChanged", wx, wy, wz);

    return true;
  }

  update(playerPos: readonly [number, number, number]): void {
    const t0 = performance.now();

    const playerCX = Math.floor(playerPos[0] / CHUNK_SIZE_X);
    const playerCY = Math.floor(playerPos[1] / CHUNK_SIZE_Y);
    const playerCZ = Math.floor(playerPos[2] / CHUNK_SIZE_Z);

    if (
      playerCX !== this.lastPlayerCX ||
      playerCY !== this.lastPlayerCY ||
      playerCZ !== this.lastPlayerCZ
    ) {
      this.lastPlayerCX = playerCX;
      this.lastPlayerCY = playerCY;
      this.lastPlayerCZ = playerCZ;

      this.syncChunks(playerCX, playerCY, playerCZ);
    }

    // Drain completed worker responses get to see another day
    for (const response of this.workerPool.drainCompleted()) {
      const chunk = this.chunks.get(response.key);
      if (!chunk) continue;

      if (response.type === "generated") {
        chunk.setBlocks(response.blocks, response.solidCount);
        chunk.state = ChunkState.Generated;
        continue;
      }

      // type === "meshed"
      chunk.isMeshing = false;

      if (response.version !== chunk.version) continue; // Ignore stale responses

      this.lastMeshMs = response.durationMs;
      this.avgMeshMs =
        this.avgMeshMs === 0
          ? this.lastMeshMs
          : this.avgMeshMs * (1 - EMA_ALPHA) + this.lastMeshMs * EMA_ALPHA;

      chunk.uploadMesh(this.device, {
        vertices: response.vertices,
        indices: response.indices,
        wireframeIndices: response.wireframeIndices,
      });
      chunk.state = ChunkState.Ready;
      chunk.dirty = false;
      this.renderableDirty = true;
    }

    // Now we check for the capacity of workers and then give more pending jobs to the slaves.
    let capacity = this.workerPool.availableCapacity;
    if (capacity > 0) {
      const toGen: Chunk[] = [];
      const toMesh: Chunk[] = [];

      for (const chunk of this.chunks.values()) {
        if (chunk.state === ChunkState.Empty) {
          toGen.push(chunk);
        } else if (
          (chunk.state === ChunkState.Generated || chunk.dirty) &&
          !chunk.isMeshing &&
          this.withinRenderDistance(chunk, playerCX, playerCY, playerCZ) &&
          this.hasAllNeighborsGenerated(chunk)
        ) {
          if (chunk.isEmpty) {
            chunk.destroyMesh();
            chunk.state = ChunkState.Ready;
            chunk.dirty = false;
            this.renderableDirty = true;
          } else {
            toMesh.push(chunk);
          }
        }
      }

      // Using simpler distance metric is to not convert to sqrt for performance
      const distSq = (c: Chunk): number => {
        const dx = c.cx - playerCX;
        const dy = c.cy - playerCY;
        const dz = c.cz - playerCZ;

        return dx * dx + dy * dy + dz * dz;
      };

      toMesh.sort((a, b) => {
        if (a.dirty !== b.dirty) return a.dirty ? -1 : 1;
        return distSq(a) - distSq(b);
      });
      toGen.sort((a, b) => distSq(a) - distSq(b));

      for (const chunk of toMesh) {
        if (capacity <= 0) break;

        const sampler = this.chunkSampler.bind(chunk, this.getChunkByCoords);
        const blocks = packBlocks(chunk, sampler);

        chunk.isMeshing = true;
        this.workerPool.dispatch(
          {
            type: "mesh",
            key: chunk.key,
            cx: chunk.cx,
            cy: chunk.cy,
            cz: chunk.cz,
            version: chunk.version,
            mesherName: this.mesher.name,
            blocks,
          },
          [blocks.buffer],
        );
        capacity--;
      }

      for (const chunk of toGen) {
        if (capacity <= 0) break;
        chunk.state = ChunkState.Generating;
        this.workerPool.dispatch({
          type: "generate",
          key: chunk.key,
          cx: chunk.cx,
          cy: chunk.cy,
          cz: chunk.cz,
        });
        capacity--;
      }
    }

    FrameStats.setGauge(FrameStats.KEY.CHUNK_GEN_MS, performance.now() - t0);
    FrameStats.setGauge(FrameStats.KEY.ACTIVE_CHUNKS, this.chunks.size);
  }

  getRenderableChunks(): readonly Chunk[] {
    if (this.renderableDirty) {
      this.renderableList = [];

      for (const chunk of this.chunks.values()) {
        if (chunk.gpuMesh && chunk.gpuMesh.indexBuffer.size > 0) {
          this.renderableList.push(chunk);
        }
      }
      this.renderableDirty = false;
    }
    return this.renderableList;
  }

  isChunkGenerated(wx: number, wy: number, wz: number): boolean {
    const cx = Math.floor(wx) >> CHUNK_SHIFT;
    const cy = Math.floor(wy) >> CHUNK_SHIFT;
    const cz = Math.floor(wz) >> CHUNK_SHIFT;

    if (cz < this.minChunkY) return true;

    const chunk = this.chunks.get(chunkKey(cx, cy, cz));

    return chunk !== undefined && chunk.state >= ChunkState.Generated;
  }

  estimateVRAMUsage(): number {
    let total = 0;
    for (const chunk of this.chunks.values()) {
      if (chunk.gpuMesh) total += chunk.gpuMesh.vramBytes;
    }
    return total;
  }

  destroy(): void {
    for (const chunk of this.chunks.values()) {
      chunk.destroyMesh();
    }
    this.chunks.clear();
    this.renderableList = [];

    this.workerPool.destroy();
  }

  // === Meshing Benchy ===
  getMeshTiming(): { lastMs: number; avgMs: number } {
    return { lastMs: this.lastMeshMs, avgMs: this.avgMeshMs };
  }

  remeshAll(): void {
    for (const chunk of this.chunks.values()) {
      if (chunk.state === ChunkState.Ready || chunk.isMeshing) {
        chunk.version++;
        chunk.dirty = true;
      }
    }
  }

  benchMesher(mesher: Mesher): MesherBenchResult {
    const targets: Chunk[] = [];

    for (const chunk of this.chunks.values()) {
      if (
        chunk.state >= ChunkState.Generated && // Checks the state of Chunks first
        !chunk.isEmpty && // Checks if the chunk is actually not empty so it can be benched
        !Number.isNaN(this.lastPlayerCX) && // We will just check one of the last player metrics if that is Nan because this is not possible but a safeguard to the shitty code I write
        this.withinRenderDistance(
          chunk,
          this.lastPlayerCX,
          this.lastPlayerCY,
          this.lastPlayerCZ,
        ) // Just check that the chunks we are trying to load, doesn't try to be outside the rendered area else, there is no use of it.
      ) {
        targets.push(chunk);
      }
    }

    let triangles = 0;
    let vramBytes = 0;

    const t0 = performance.now();
    for (const chunk of targets) {
      const sampler = this.chunkSampler.bind(chunk, this.getChunkByCoords);
      const data = mesher.mesh(chunk, sampler);
      triangles += data.indices.length / 3;
      vramBytes +=
        data.vertices.byteLength +
        data.indices.byteLength +
        data.wireframeIndices.byteLength;
    }
    const totalMs = performance.now() - t0;

    return {
      name: mesher.name,
      chunks: targets.length,
      totalMs,
      avgMs: targets.length > 0 ? totalMs / targets.length : 0,
      triangles,
      vramBytes,
    };
  }

  // === Private Helpers ===
  private syncChunks(
    centerCX: number,
    centerCY: number,
    centerCZ: number,
  ): void {
    const genRadius = this.renderDistance + 1;
    const unloadRadius = genRadius + 1;

    // Unload far chunks
    for (const [key, chunk] of this.chunks) {
      if (
        Math.abs(chunk.cx - centerCX) > unloadRadius ||
        Math.abs(chunk.cy - centerCY) > unloadRadius ||
        Math.abs(chunk.cz - centerCZ) > unloadRadius
      ) {
        chunk.destroyMesh();
        this.chunks.delete(key);
        this.renderableDirty = true;
      }
    }

    // Generate new chunks
    for (let dy = -genRadius; dy <= genRadius; dy++) {
      const cy = centerCY + dy;
      if (cy < this.minChunkY) continue;

      for (let dx = -genRadius; dx <= genRadius; dx++) {
        const cx = centerCX + dx;
        for (let dz = -genRadius; dz <= genRadius; dz++) {
          const cz = centerCZ + dz;

          const key = chunkKey(cx, cy, cz);
          if (!this.chunks.has(key)) {
            const chunk = new Chunk(cx, cy, cz, key);
            this.chunks.set(key, chunk);
          }
        }
      }
    }
  }

  private hasAllNeighborsGenerated(chunk: Chunk): boolean {
    for (let dy = -1; dy <= 1; dy++) {
      const ny = chunk.cy + dy;
      if (ny < this.minChunkY) continue;

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          const neighbor = this.chunks.get(
            chunkKey(chunk.cx + dx, ny, chunk.cz + dz),
          );
          if (!neighbor || neighbor.state < ChunkState.Generated) {
            return false;
          }
        }
      }
    }

    return true;
  }

  private withinRenderDistance(
    chunk: Chunk,
    cx: number,
    cy: number,
    cz: number,
  ): boolean {
    return (
      Math.abs(chunk.cx - cx) <= this.renderDistance &&
      Math.abs(chunk.cy - cy) <= this.renderDistance &&
      Math.abs(chunk.cz - cz) <= this.renderDistance
    );
  }
}
