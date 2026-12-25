import {
  createNoise2D,
  createNoise3D,
  type NoiseFunction2D,
  type NoiseFunction3D,
} from "simplex-noise";
import {
  CHUNK_SIZE,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
  CHUNK_VOLUME,
} from "../../gpu/gpuLimits";
import { Block, type BlockId } from "./chunk/Chunk";

export interface ChunkData {
  blocks: Uint8Array | null;
  solidCount: number;
}

const STEP = 4;
const INV_STEP = 1 / STEP; // 0.25
const CELLS = CHUNK_SIZE / STEP; // 8

const GRID = CELLS + 1; // 9 sample points per axis
const GRID_AREA = GRID * GRID; // 81 sample points per slice

/**
 * Reference: https://github.com/cprosche/mulberry32
 * This is needed because, this will create just one PRNG number
 * Which will be fed into the different Noise Functions to give us the right Noise
 * and adding everything will give us the terrain.
 * @param seed
 * @returns
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Reference: Gemini AI
 * LMAO, What the hell is this?
 *
 */
export class TerrainGenerator {
  private readonly heightNoise: NoiseFunction2D;
  private readonly ridgeNoise: NoiseFunction2D;
  private readonly cavernNoise: NoiseFunction3D;
  private readonly tunnelNoiseA: NoiseFunction3D;
  private readonly tunnelNoiseB: NoiseFunction3D;

  private readonly heights = new Float32Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
  private readonly caveGrid = new Float32Array(GRID * GRID * GRID);

  private readonly snowLines = new Int16Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);

  constructor(seed: number = 69420) {
    this.heightNoise = createNoise2D(mulberry32(seed));
    this.ridgeNoise = createNoise2D(mulberry32(seed + 69));
    this.cavernNoise = createNoise3D(mulberry32(seed + 420));
    this.tunnelNoiseA = createNoise3D(mulberry32(seed + 42069));
    this.tunnelNoiseB = createNoise3D(mulberry32(seed + 69420));
  }

  generate(cx: number, cy: number, cz: number): ChunkData {
    const baseX = cx * CHUNK_SIZE_X;
    const baseY = cy * CHUNK_SIZE_Y;
    const baseZ = cz * CHUNK_SIZE_Z;

    // 1. Sample 32x32 surface heightmap once for this chunk
    let maxHeight = -Infinity;
    for (let z = 0; z < CHUNK_SIZE_Z; z++) {
      const wz = baseZ + z;
      const row = z << 5;
      for (let x = 0; x < CHUNK_SIZE_X; x++) {
        const wx = baseX + x;
        const h = this.sampleHeight(baseX + x, wz);
        this.heights[row | x] = h;

        this.snowLines[row | x] =
          74 + Math.floor(this.ridgeNoise(wx * 0.02, wz * 0.02) * 7);

        if (h > maxHeight) maxHeight = h;
      }
    }

    // Fast path: entire chunk is sky air
    if (baseY > maxHeight) {
      return { blocks: null, solidCount: 0 };
    }

    // Only evaluate 3D cave grid up to the highest active 4x4x4 cell in this chunk
    const activeCellY = Math.min(CELLS, ((maxHeight - baseY) >> 2) + 1);

    // 2. Sample 3D cave field on the coarse 9x9x9 lattice
    for (let gy = 0; gy <= activeCellY; gy++) {
      const wy = baseY + (gy << 2);
      const yOffset = gy * GRID_AREA;
      for (let gz = 0; gz < GRID; gz++) {
        const wz = baseZ + (gz << 2);
        const zOffset = yOffset + gz * GRID;
        for (let gx = 0; gx < GRID; gx++) {
          this.caveGrid[zOffset + gx] = this.sampleCave(
            baseX + (gx << 2),
            wy,
            wz,
          );
        }
      }
    }

    // 3. Fill 32^3 voxels cell-by-cell with trilinear convex-hull skipping
    const blocks = new Uint8Array(CHUNK_VOLUME);
    let solidCount = 0;

    for (let gy = 0; gy < activeCellY; gy++) {
      const y0 = gy << 2;
      const yOff0 = gy * GRID_AREA;
      const yOff1 = yOff0 + GRID_AREA;

      for (let gz = 0; gz < CELLS; gz++) {
        const z0 = gz << 2;
        const zOff0 = gz * GRID;
        const zOff1 = zOff0 + GRID;

        for (let gx = 0; gx < CELLS; gx++) {
          const x0 = gx << 2;

          const c000 = this.caveGrid[yOff0 + zOff0 + gx]!;
          const c100 = this.caveGrid[yOff0 + zOff0 + gx + 1]!;
          const c001 = this.caveGrid[yOff0 + zOff1 + gx]!;
          const c101 = this.caveGrid[yOff0 + zOff1 + gx + 1]!;
          const c010 = this.caveGrid[yOff1 + zOff0 + gx]!;
          const c110 = this.caveGrid[yOff1 + zOff0 + gx + 1]!;
          const c011 = this.caveGrid[yOff1 + zOff1 + gx]!;
          const c111 = this.caveGrid[yOff1 + zOff1 + gx + 1]!;

          // Convex-hull early out: entire 4x4x4 cell is carved cave air
          const minC = Math.min(c000, c100, c001, c101, c010, c110, c011, c111);
          if (minC > 0) continue;

          // Convex-hull fast path: no caves touch this 4x4x4 cell
          const maxC = Math.max(c000, c100, c001, c101, c010, c110, c011, c111);
          if (maxC <= 0) {
            for (let dy = 0; dy < STEP; dy++) {
              const y = y0 + dy;
              const wy = baseY + y;
              const yShift = y << 10;
              for (let dz = 0; dz < STEP; dz++) {
                const z = z0 + dz;
                const hRow = z << 5;
                const rowShift = yShift | (z << 5);
                for (let dx = 0; dx < STEP; dx++) {
                  const x = x0 + dx;
                  const surfaceY = this.heights[hRow | x]!;
                  if (wy <= surfaceY) {
                    blocks[rowShift | x] = this.pickBlock(
                      wy,
                      surfaceY,
                      this.snowLines[hRow | x]!,
                    );
                    solidCount++;
                  }
                }
              }
            }
            continue;
          }

          // Boundary cell: trilinearly interpolate cave density per voxel
          for (let dy = 0; dy < STEP; dy++) {
            const y = y0 + dy;
            const wy = baseY + y;
            const yShift = y << 10;
            const ty = dy * INV_STEP;

            const c00 = c000 + (c010 - c000) * ty;
            const c10 = c100 + (c110 - c100) * ty;
            const c01 = c001 + (c011 - c001) * ty;
            const c11 = c101 + (c111 - c101) * ty;

            for (let dz = 0; dz < STEP; dz++) {
              const z = z0 + dz;
              const hRow = z << 5;
              const rowShift = yShift | (z << 5);
              const tz = dz * INV_STEP;

              const c0 = c00 + (c01 - c00) * tz;
              const c1 = c10 + (c11 - c10) * tz;

              for (let dx = 0; dx < STEP; dx++) {
                const x = x0 + dx;
                const surfaceY = this.heights[hRow | x]!;
                if (wy > surfaceY) continue;

                // Keep solid bedrock floor at y = 0..1
                if (wy > 1) {
                  const density = c0 + (c1 - c0) * (dx * INV_STEP);
                  if (density > 0) continue;
                }

                blocks[rowShift | x] = this.pickBlock(
                  wy,
                  surfaceY,
                  this.snowLines[hRow | x]!,
                );
                solidCount++;
              }
            }
          }
        }
      }
    }

    return {
      blocks: solidCount > 0 ? blocks : null,
      solidCount,
    };
  }

  private sampleHeight(wx: number, wz: number): number {
    // Broad continental elevation [-1, 1]

    // 0.0025 is the frequency of the noise function
    // lambda = 1 / f, thus the wavelength is 400 blocks, which is the size of a chunk
    const cont = this.heightNoise(wx * 0.0025, wz * 0.0025);

    // 3-octave fBm rolling hills
    const hills =
      this.heightNoise(wx * 0.007, wz * 0.007) * 16 +
      this.heightNoise(wx * 0.015, wz * 0.015) * 7 +
      this.heightNoise(wx * 0.032, wz * 0.032) * 3;

    // Sharp mountain ridges emerging in high-continental zones
    const r = 1 - Math.abs(this.ridgeNoise(wx * 0.0045, wz * 0.0045));
    const ridgeMask = Math.max(0, cont + 0.15);
    const mountains = r * r * r * 52 * ridgeMask;

    return Math.max(8, Math.floor(38 + cont * 14 + hills + mountains));
  }

  /**
   * Signed cave scalar field: values > 0 carve air, values <= 0 remain rock.
   * Combines large 3D caverns with 1D intersecting-surface tunnels ("spaghetti").
   */
  private sampleCave(wx: number, wy: number, wz: number): number {
    // Taper caves shut near the bedrock floor so nothing punctures into the void
    if (wy <= 2) return -1;

    // Large underground caverns (vertically squashed for wider halls)
    const cavern = this.cavernNoise(wx * 0.022, wy * 0.036, wz * 0.022) - 0.52;

    // Winding spaghetti tunnels: intersection of two transverse zero-isosurfaces
    const ta = this.tunnelNoiseA(wx * 0.024, wy * 0.032, wz * 0.024);
    const tb = this.tunnelNoiseB(wx * 0.024, wy * 0.032, wz * 0.024);
    const tunnel = (0.042 - (ta * ta + tb * tb)) * 4.0;

    return Math.max(cavern, tunnel);
  }

  private pickBlock(wy: number, surfaceY: number, snowLine: number): BlockId {
    const depth = surfaceY - wy;
    if (depth === 0) {
      return wy >= snowLine ? Block.Snow : Block.Grass;
    }
    if (depth <= 3) {
      return wy >= snowLine + 4 ? Block.Stone : Block.Dirt;
    }
    return wy <= 14 ? Block.Deepslate : Block.Stone;
  }
}
