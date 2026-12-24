const EMA_ALPHA = 0.15;

import { FrameStats } from "../../debug/stats/FrameStats";
import {
  CHUNK_MASK,
  CHUNK_SHIFT,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
} from "../../gpu/gpuLimits";
import { globalBus } from "../events/EventBus";
import { Block, Chunk, ChunkState, type BlockId } from "./Chunk";
import { ChunkSampler } from "./ChunkSampler";
import type { BlockSampler, Mesher } from "./mesher/Mesher";
import { TerrainGenerator } from "./TerrainGenerator";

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
  private readonly generator: TerrainGenerator;
  private mesher: Mesher;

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
  frameBudgetMs: number;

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

    this.frameBudgetMs = config?.frameBudgetMs ?? 3.5;

    this.generator = new TerrainGenerator();
  }

  // === Mesher Functions ===
  getMesherName(): string {
    return this.mesher.name;
  }

  setMesher(mesher: Mesher): void {
    if (this.mesher == mesher) return;
    this.mesher = mesher;

    for (const chunk of this.chunks.values()) {
      if (chunk.state === ChunkState.Ready) {
        chunk.dirty = true;
      }
    }
  }

  // === Configuration Functions ===
  setConfig(config: ChunkManagerConfig): void {
    if (config.renderDistance !== undefined) {
      this.renderDistance = config.renderDistance;
    }
    if (config.frameBudgetMs !== undefined) {
      this.frameBudgetMs = config.frameBudgetMs;
    }

    // Stop Updating each time
    const previousRenderDistance = this.renderDistance;
    if (this.renderDistance !== previousRenderDistance) {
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
    if (!chunk || chunk.state === ChunkState.Empty) return Block.Air;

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
    if (!chunk || chunk.state === ChunkState.Empty) return false;

    const lx = wx & CHUNK_MASK;
    const ly = wy & CHUNK_MASK;
    const lz = wz & CHUNK_MASK;

    if (!chunk.setBlock(lx, ly, lz, blockId)) return false;

    chunk.dirty = true;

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
          }
        }
      }
    }

    globalBus.emit("world:blockChanged", wx, wy, wz);

    return true;
  }

  update(playerPos: readonly [number, number, number]): void {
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

    const startTime = performance.now();
    const deadlineTime = startTime + this.frameBudgetMs;

    const toGen: Chunk[] = [];
    const toMesh: Chunk[] = [];

    for (const chunk of this.chunks.values()) {
      if (chunk.state === ChunkState.Empty) {
        toGen.push(chunk);
      } else if (
        (chunk.state === ChunkState.Generated || chunk.dirty) &&
        this.withinRenderDistance(chunk, playerCX, playerCY, playerCZ) &&
        this.hasAllNeighborsGenerated(chunk)
      ) {
        toMesh.push(chunk);
      }
    }

    // Using simpler distance metric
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

    for (const chunk of toGen) {
      if (performance.now() >= deadlineTime) break;
      this.generator.generate(chunk);
      chunk.state = ChunkState.Generated;
    }

    for (const chunk of toMesh) {
      if (performance.now() >= deadlineTime) break;

      const meshStart = performance.now();
      const sampler = this.chunkSampler.bind(chunk, this.getChunkByCoords);
      const mesh = this.mesher.mesh(chunk, sampler);

      this.lastMeshMs = performance.now() - meshStart;
      this.avgMeshMs =
        this.avgMeshMs === 0
          ? this.lastMeshMs
          : this.avgMeshMs * (1 - EMA_ALPHA) + this.lastMeshMs * EMA_ALPHA;

      chunk.uploadMesh(this.device, mesh);
      chunk.state = ChunkState.Ready;
      chunk.dirty = false;
      this.renderableDirty = true;
    }

    FrameStats.setGauge(
      FrameStats.KEY.CHUNK_GEN_MS,
      performance.now() - startTime,
    );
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
  }

  // === Meshing Benchy ===
  getMeshTiming(): { lastMs: number; avgMs: number } {
    return { lastMs: this.lastMeshMs, avgMs: this.avgMeshMs };
  }

  remeshAll(): void {
    for (const chunk of this.chunks.values()) {
      if (chunk.state === ChunkState.Ready) {
        chunk.dirty = true;
      }
    }
  }

  benchMesher(mesher: Mesher): MesherBenchResult {
    const targets: Chunk[] = [];

    for (const chunk of this.chunks.values()) {
      if (
        chunk.state !== ChunkState.Empty && // Checks the state of Chunks first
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
          if (!neighbor || neighbor.state === ChunkState.Empty) {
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
