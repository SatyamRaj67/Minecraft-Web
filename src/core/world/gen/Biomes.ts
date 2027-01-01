import { Block, type BlockId } from "../chunk/Chunk";

export const BiomeId = {
  Plains: 0,
  Forest: 1,
  Taiga: 2,
  Desert: 3,
  Snowy: 4,
} as const;
export type BiomeId = (typeof BiomeId)[keyof typeof BiomeId];

export type TreeKind = "none" | "oak";

export interface BiomeDef {
  readonly id: BiomeId;
  readonly name: string;
  /** Parameters [-1..1] */
  readonly targetTemp: number;
  readonly targetMoist: number;

  /** Terrain Shaping */
  readonly baseHeight: number;
  readonly heightAmp: number;
  readonly ridgeAmp: number;

  /** Surface Composition */
  readonly surfaceBlock: BlockId;
  readonly fillerBlock: BlockId;
  readonly fillerDepth: number;

  /** Vegetation */
  readonly treeKind: TreeKind;
  readonly treeDensity: number;
}

export const BIOMES: readonly BiomeDef[] = [
  {
    id: BiomeId.Plains,
    name: "Plains",
    targetTemp: 0.25,
    targetMoist: -0.1,
    baseHeight: 54,
    heightAmp: 7,
    ridgeAmp: 2,
    surfaceBlock: Block.Grass,
    fillerBlock: Block.Dirt,
    fillerDepth: 3,
    treeKind: "oak",
    treeDensity: 0.08,
  },
  {
    id: BiomeId.Forest,
    name: "Forest",
    targetTemp: 0.2,
    targetMoist: 0.6,
    baseHeight: 58,
    heightAmp: 12,
    ridgeAmp: 4,
    surfaceBlock: Block.Grass,
    fillerBlock: Block.Dirt,
    fillerDepth: 4,
    treeKind: "oak",
    treeDensity: 0.55,
  },
  {
    id: BiomeId.Taiga,
    name: "Taiga",
    targetTemp: -0.55,
    targetMoist: 0.35,
    baseHeight: 60,
    heightAmp: 14,
    ridgeAmp: 6,
    surfaceBlock: Block.Grass,
    fillerBlock: Block.Dirt,
    fillerDepth: 3,
    treeKind: "none",
    treeDensity: 0.45,
  },
  {
    id: BiomeId.Desert,
    name: "Desert",
    targetTemp: 0.85,
    targetMoist: -0.7,
    baseHeight: 53,
    heightAmp: 8,
    ridgeAmp: 2,
    surfaceBlock: Block.Sand,
    fillerBlock: Block.Sand,
    fillerDepth: 5,
    treeKind: "none",
    treeDensity: 0.14,
  },
  {
    id: BiomeId.Snowy,
    name: "Snowy Peaks",
    targetTemp: -0.8,
    targetMoist: -0.4,
    baseHeight: 74,
    heightAmp: 22,
    ridgeAmp: 24,
    surfaceBlock: Block.Snow,
    fillerBlock: Block.Stone,
    fillerDepth: 2,
    treeKind: "none",
    treeDensity: 0.1,
  },
];

export interface BiomeSample {
  dominant: BiomeDef;
  baseHeight: number;
  heightAmp: number;
  ridgeAmp: number;
}

/**
 * ! AI Generated Code Below, Be aware!!
 */
const BLEND_SIGMA_SQ_2 = 2 * 0.42 * 0.42;

export function sampleBlendedBiome(temp: number, moist: number): BiomeSample {
  let weightSum = 0;
  let baseHeight = 0;
  let heightAmp = 0;
  let ridgeAmp = 0;

  let bestBiome = BIOMES[0]!;
  let bestWeight = -1;

  for (const b of BIOMES) {
    const dt = temp - b.targetTemp;
    const dm = moist - b.targetMoist;
    const w = Math.exp(-(dt * dt + dm * dm) / BLEND_SIGMA_SQ_2);

    weightSum += w;
    baseHeight += b.baseHeight * w;
    heightAmp += b.heightAmp * w;
    ridgeAmp += b.ridgeAmp * w;

    if (w > bestWeight) {
      bestWeight = w;
      bestBiome = b;
    }
  }

  const inv = 1 / Math.max(weightSum, 1e-6);
  return {
    dominant: bestBiome,
    baseHeight: baseHeight * inv,
    heightAmp: heightAmp * inv,
    ridgeAmp: ridgeAmp * inv,
  };
}
