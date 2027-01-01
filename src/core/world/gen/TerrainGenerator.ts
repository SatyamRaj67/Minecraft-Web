import {
  createNoise2D,
  createNoise3D,
  type NoiseFunction2D,
  type NoiseFunction3D,
} from "simplex-noise";
import {
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
  CHUNK_VOLUME,
} from "../../../gpu/gpuLimits";
import { Block, type BlockId } from "../chunk/Chunk";
import { hash2D, mulberry32 } from "./Prng";
import { sampleBlendedBiome, type BiomeDef } from "./Biomes";

export interface ChunkData {
  blocks: Uint8Array | null;
  solidCount: number;
}

export const SEA_LEVEL = 54;
export const DEEPSLATE_Y = 20;

const TREE_CELL = 6;
const TREE_PAD = 2; // canopy radius

interface ColumnSample {
  height: number;
  biome: BiomeDef;
}

/**
 * Reference: Gemini AI
 * LMAO, What the hell is this?
 */
export class TerrainGenerator {
  readonly seed: number;

  private readonly tempNoise: NoiseFunction2D;
  private readonly moistNoise: NoiseFunction2D;
  private readonly contNoise: NoiseFunction2D;
  private readonly detailNoise: NoiseFunction2D;
  private readonly ridgeNoise: NoiseFunction2D;
  private readonly caveNoiseA: NoiseFunction3D;
  private readonly caveNoiseB: NoiseFunction3D;

  constructor(seed: number = 69420) {
    this.seed = seed;

    this.tempNoise = createNoise2D(mulberry32(seed ^ 0x111111));
    this.moistNoise = createNoise2D(mulberry32(seed ^ 0x222222));
    this.contNoise = createNoise2D(mulberry32(seed ^ 0x333333));
    this.detailNoise = createNoise2D(mulberry32(seed ^ 0x444444));
    this.ridgeNoise = createNoise2D(mulberry32(seed ^ 0x555555));
    this.caveNoiseA = createNoise3D(mulberry32(seed ^ 0x666666));
    this.caveNoiseB = createNoise3D(mulberry32(seed ^ 0x777777));
  }

  generate(cx: number, cy: number, cz: number): ChunkData {
    const minX = cx * CHUNK_SIZE_X;
    const minY = cy * CHUNK_SIZE_Y;
    const minZ = cz * CHUNK_SIZE_Z;
    const maxY = minY + CHUNK_SIZE_Y - 1;

    if (minY > 256) {
      return { blocks: null, solidCount: 0 };
    }

    const blocks = new Uint8Array(CHUNK_VOLUME);
    let solidCount = 0;

    // === Stage 1: Base Terrain Generation ===
    for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
      const wz = minZ + lz;
      for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
        const wx = minX + lx;
        const col = this.sampleColumn(wx, wz);
        const surfaceY = col.height;

        // Skip column that is above both terrain and sea level
        const topFilled = Math.max(surfaceY, SEA_LEVEL);
        if (minY > topFilled) continue;

        const isBeach = surfaceY <= SEA_LEVEL + 2;
        const topBlock =
          surfaceY >= 92
            ? Block.Snow
            : isBeach
              ? Block.Sand
              : col.biome.surfaceBlock;
        const fillerBlock = isBeach ? Block.Sand : col.biome.fillerBlock;

        const yEnd = Math.min(maxY, topFilled);
        for (let wy = minY; wy <= yEnd; wy++) {
          let id: BlockId = Block.Air;

          if (wy > surfaceY) {
            id = Block.Water;
          } else {
            if (
              wy > 2 &&
              wy < surfaceY - 2 &&
              !(surfaceY <= SEA_LEVEL && wy > surfaceY - 5)
            ) {
              if (this.isCave(wx, wy, wz)) continue;
            }

            if (wy === surfaceY) {
              id = topBlock;
            } else if (wy >= surfaceY - col.biome.fillerDepth) {
              id = fillerBlock;
            } else if (
              wy <
              DEEPSLATE_Y + ((hash2D(this.seed, wx, wz) * 4) | 0)
            ) {
              id = Block.Deepslate;
            } else {
              id = Block.Stone;
            }
          }

          if (id !== Block.Air) {
            const ly = wy - minY;
            blocks[(ly << 10) | (lz << 5) | lx] = id;
            solidCount++;
          }
        }
      }
    }

    // === Stage 2: Feature Stamping ===
    solidCount = this.stampFeatures(blocks, solidCount, minX, minY, minZ);

    if (solidCount === 0) {
      return { blocks: null, solidCount: 0 };
    }
    return { blocks, solidCount };
  }

  sampleColumn(wx: number, wz: number): ColumnSample {
    const temp = this.fbm2D(this.tempNoise, wx * 0.0022, wz * 0.0022, 3);
    const moist = this.fbm2D(this.moistNoise, wx * 0.0022, wz * 0.0022, 3);
    const biomeSample = sampleBlendedBiome(temp, moist);

    // Continentalness carves broad ocean basins vs inland terrain
    const cont = this.fbm2D(this.contNoise, wx * 0.003, wz * 0.003, 3);
    const oceanDip = cont < -0.15 ? (cont + 0.15) * 42 : cont * 10;

    // Rolling hills + sharp mountain ridges
    const hills = this.fbm2D(this.detailNoise, wx * 0.012, wz * 0.012, 4);
    const r = 1.0 - Math.abs(this.ridgeNoise(wx * 0.008, wz * 0.008));
    const ridge = r * r;

    const h =
      biomeSample.baseHeight +
      oceanDip +
      hills * biomeSample.heightAmp +
      ridge * biomeSample.ridgeAmp;

    return {
      height: Math.max(4, Math.floor(h)),
      biome: biomeSample.dominant,
    };
  }

  private isCave(wx: number, wy: number, wz: number): boolean {
    const a = this.caveNoiseA(wx * 0.032, wy * 0.042, wz * 0.032);
    const b = this.caveNoiseB(wx * 0.032, wy * 0.042, wz * 0.032);
    // Spaghetti tunnels where two 3D noise fields simultaneously cross near zero
    return a * a + b * b < 0.012;
  }

  // === Private Helpers ===
  private fbm2D(
    noise: NoiseFunction2D,
    x: number,
    z: number,
    octaves: number,
  ): number {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;

    for (let i = 0; i < octaves; i++) {
      sum += noise(x * freq, z * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  private stampFeatures(
    blocks: Uint8Array,
    solidCount: number,
    minX: number,
    minY: number,
    minZ: number,
  ): number {
    const cellMinX = Math.floor((minX - TREE_PAD) / TREE_CELL);
    const cellMaxX = Math.floor(
      (minX + CHUNK_SIZE_X - 1 + TREE_PAD) / TREE_CELL,
    );
    const cellMinZ = Math.floor((minZ - TREE_PAD) / TREE_CELL);
    const cellMaxZ = Math.floor(
      (minZ + CHUNK_SIZE_Z - 1 + TREE_PAD) / TREE_CELL,
    );

    const setIfInChunk = (
      wx: number,
      wy: number,
      wz: number,
      block: BlockId,
      onlyReplaceAir: boolean,
    ) => {
      const lx = wx - minX;
      const ly = wy - minY;
      const lz = wz - minZ;
      if (
        lx < 0 ||
        lx >= CHUNK_SIZE_X ||
        ly < 0 ||
        ly >= CHUNK_SIZE_Y ||
        lz < 0 ||
        lz >= CHUNK_SIZE_Z
      ) {
        return;
      }
      const idx = (ly << 10) | (lz << 5) | lx;
      const prev = blocks[idx]!;
      if (onlyReplaceAir && prev !== Block.Air) return;
      if (prev === Block.Air && block !== Block.Air) solidCount++;
      blocks[idx] = block;
    };

    for (let gz = cellMinZ; gz <= cellMaxZ; gz++) {
      for (let gx = cellMinX; gx <= cellMaxX; gx++) {
        // Pick one jittered candidate inside the cell (1-block margin prevents trunk collisions)
        const ox =
          1 + Math.floor(hash2D(this.seed ^ 0xaaa1, gx, gz) * (TREE_CELL - 2));
        const oz =
          1 + Math.floor(hash2D(this.seed ^ 0xbbb2, gx, gz) * (TREE_CELL - 2));
        const tx = gx * TREE_CELL + ox;
        const tz = gz * TREE_CELL + oz;

        const col = this.sampleColumn(tx, tz);
        const { biome, height } = col;

        if (biome.treeKind === "none") continue;
        if (height <= SEA_LEVEL + 2) continue; // Keep beaches and oceans clear
        if (hash2D(this.seed ^ 0xccc3, tx, tz) >= biome.treeDensity) continue;

        // Vertical bounds quick skip
        const baseY = height + 1;
        if (baseY + 12 < minY || baseY >= minY + CHUNK_SIZE_Y) continue;

        const variation = hash2D(this.seed ^ 0xddd4, tx, tz);

        if (biome.treeKind === "oak") {
          this.stampOak(
            tx,
            baseY,
            tz,
            4 + Math.floor(variation * 3),
            setIfInChunk,
          );
        }
      }
    }

    return solidCount;
  }

  private stampOak(
    tx: number,
    baseY: number,
    tz: number,
    trunkH: number,
    put: (
      x: number,
      y: number,
      z: number,
      b: BlockId,
      onlyAir: boolean,
    ) => void,
  ): void {
    // Leaves
    const topY = baseY + trunkH;
    for (let dy = -2; dy <= 1; dy++) {
      const radius = dy <= -1 ? 2 : 1;
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          // Soften square corners
          if (Math.abs(dx) === radius && Math.abs(dz) === radius) {
            if (
              dy === 1 ||
              hash2D(this.seed, tx + dx, tz + dz + dy * 17) < 0.5
            ) {
              continue;
            }
          }
          put(tx + dx, topY + dy, tz + dz, Block.OakLeaves, true);
        }
      }
    }

    // Trunk
    for (let i = 0; i < trunkH; i++) {
      put(tx, baseY + i, tz, Block.OakLog, false);
    }
  }
}
