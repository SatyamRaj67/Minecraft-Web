import { assert } from "../../debug/Assert";
import { Block, BLOCK_COUNT, type BlockId } from "./chunk/Chunk";
import type { FaceId } from "./mesher/MeshBuilder";

export const RenderLayer = {
  None: 0,
  Opaque: 1,
  Cutout: 2,
  Translucent: 3,
} as const;
export type RenderLayer = (typeof RenderLayer)[keyof typeof RenderLayer];

export const TexLayer = {
  Deepslate: 0,
  Stone: 1,
  Dirt: 2,
  GrassTop: 3,
  GrassSide: 4,
  Snow: 5,
  Sand: 6,
  Water: 7,
  OakLog: 8,
  OakLogTop: 9,
  OakLeaves: 10,
} as const;
export type TexLayerId = (typeof TexLayer)[keyof typeof TexLayer];

export interface TextureSource {
  readonly layer: TexLayerId;
  readonly url: string;
}
const BASE = import.meta.env.BASE_URL;

export const TEXTURE_LAYERS: readonly TextureSource[] = [
  {
    layer: TexLayer.Deepslate,
    url: `${BASE}assets/textures/blocks/deepslate.png`,
  },
  { layer: TexLayer.Stone, url: `${BASE}assets/textures/blocks/stone.png` },
  { layer: TexLayer.Dirt, url: `${BASE}assets/textures/blocks/dirt.png` },
  {
    layer: TexLayer.GrassTop,
    url: `${BASE}assets/textures/blocks/grass_block_top.png`,
  },
  {
    layer: TexLayer.GrassSide,
    url: `${BASE}assets/textures/blocks/grass_block_side.png`,
  },
  { layer: TexLayer.Snow, url: `${BASE}assets/textures/blocks/snow.png` },
  { layer: TexLayer.Sand, url: `${BASE}assets/textures/blocks/sand.png` },
  {
    layer: TexLayer.Water,
    url: `${BASE}assets/textures/blocks/water_still.png`,
  },
  { layer: TexLayer.OakLog, url: `${BASE}assets/textures/blocks/oak_log.png` },
  {
    layer: TexLayer.OakLogTop,
    url: `${BASE}assets/textures/blocks/oak_log_top.png`,
  },
  {
    layer: TexLayer.OakLeaves,
    url: `${BASE}assets/textures/blocks/oak_leaves.png`,
  },
];

type SixFaces = readonly [
  TexLayerId, // 0: Front (+Z)
  TexLayerId, // 1: Up    (+Y)
  TexLayerId, // 2: Left  (-X)
  TexLayerId, // 3: Right (+X)
  TexLayerId, // 4: Down  (-Y)
  TexLayerId, // 5: Back  (-Z)
];
const allFaces = (t: TexLayerId): SixFaces => [t, t, t, t, t, t];
const pillarFaces = (
  side: TexLayerId,
  top: TexLayerId,
  bottom: TexLayerId = top,
): SixFaces => [side, top, side, side, bottom, side];

interface BlockDef {
  readonly solid: boolean;
  readonly opaque: boolean;
  readonly layer: RenderLayer;
  readonly faces: SixFaces;
}

const BLOCK_DEFS: Record<BlockId, BlockDef> = {
  [Block.Air]: {
    solid: false,
    opaque: false,
    layer: RenderLayer.None,
    faces: allFaces(TexLayer.Deepslate),
  },
  [Block.Deepslate]: {
    solid: true,
    opaque: true,
    layer: RenderLayer.Opaque,
    faces: allFaces(TexLayer.Deepslate),
  },
  [Block.Stone]: {
    solid: true,
    opaque: true,
    layer: RenderLayer.Opaque,
    faces: allFaces(TexLayer.Stone),
  },
  [Block.Dirt]: {
    solid: true,
    opaque: true,
    layer: RenderLayer.Opaque,
    faces: allFaces(TexLayer.Dirt),
  },
  [Block.Grass]: {
    solid: true,
    opaque: true,
    layer: RenderLayer.Opaque,
    faces: pillarFaces(TexLayer.GrassSide, TexLayer.GrassTop, TexLayer.Dirt),
  },
  [Block.Snow]: {
    solid: true,
    opaque: true,
    layer: RenderLayer.Opaque,
    faces: allFaces(TexLayer.Snow),
  },
  [Block.Sand]: {
    solid: true,
    opaque: true,
    layer: RenderLayer.Opaque,
    faces: allFaces(TexLayer.Sand),
  },
  [Block.Water]: {
    solid: false,
    opaque: false,
    layer: RenderLayer.Translucent,
    faces: allFaces(TexLayer.Water),
  },
  [Block.OakLog]: {
    solid: true,
    opaque: true,
    layer: RenderLayer.Opaque,
    faces: pillarFaces(TexLayer.OakLog, TexLayer.OakLogTop),
  },
  [Block.OakLeaves]: {
    solid: true,
    opaque: false,
    layer: RenderLayer.Cutout,
    faces: allFaces(TexLayer.OakLeaves),
  },
};

const BLOCK_FACE_TEXTURES = new Uint16Array(BLOCK_COUNT * 6);
const BLOCK_SOLID = new Uint8Array(BLOCK_COUNT);
const BLOCK_OPAQUE = new Uint8Array(BLOCK_COUNT);
const BLOCK_LAYER = new Uint8Array(BLOCK_COUNT);

for (let id = 0; id < BLOCK_COUNT; id++) {
  const def = BLOCK_DEFS[id as BlockId];
  BLOCK_SOLID[id] = def.solid ? 1 : 0;
  BLOCK_OPAQUE[id] = def.opaque ? 1 : 0;
  BLOCK_LAYER[id] = def.layer;
  for (let f = 0; f < 6; f++) {
    BLOCK_FACE_TEXTURES[id * 6 + f] = def.faces[f]!;
  }
}

export function getBlockFaceTexture(block: BlockId, face: FaceId): number {
  assert(block >= 0 && block < BLOCK_COUNT, `Invalid block ID: ${block}`);
  assert(face >= 0 && face < 6, `Invalid face ID: ${face}`);

  return BLOCK_FACE_TEXTURES[block * 6 + face]!;
}

export function isBlockSolid(block: BlockId): boolean {
  return BLOCK_SOLID[block] === 1;
}

export function isBlockOpaque(block: BlockId): boolean {
  return BLOCK_OPAQUE[block] === 1;
}

export function getBlockRenderLayer(block: BlockId): RenderLayer {
  return (BLOCK_LAYER[block] ?? RenderLayer.None) as RenderLayer;
}
