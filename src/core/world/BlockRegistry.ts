import { assert } from "../../debug/Assert";
import type { BlockId } from "./chunk/Chunk";
import type { FaceId } from "./mesher/MeshBuilder";

export const TexLayer = {
  Deepslate: 0,
  Stone: 1,
  Dirt: 2,
  GrassTop: 3,
  GrassSide: 4,
  Snow: 5,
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
];

// Face Order: Front(0), Up(1), Left(2), Right(3), Bottom(4), Back(5)
const BLOCK_FACE_TEXTURES = new Uint16Array([
  // AIR(0)
  0,
  0,
  0,
  0,
  0,
  0,
  // DEEPSLATE(1)
  TexLayer.Deepslate,
  TexLayer.Deepslate,
  TexLayer.Deepslate,
  TexLayer.Deepslate,
  TexLayer.Deepslate,
  TexLayer.Deepslate,
  // STONE(2)
  TexLayer.Stone,
  TexLayer.Stone,
  TexLayer.Stone,
  TexLayer.Stone,
  TexLayer.Stone,
  TexLayer.Stone,
  // DIRT(3)
  TexLayer.Dirt,
  TexLayer.Dirt,
  TexLayer.Dirt,
  TexLayer.Dirt,
  TexLayer.Dirt,
  TexLayer.Dirt,
  // GRASS(4)
  TexLayer.GrassSide,
  TexLayer.GrassTop,
  TexLayer.GrassSide,
  TexLayer.GrassSide,
  TexLayer.Dirt,
  TexLayer.GrassTop,
  // SNOW(5)
  TexLayer.Snow,
  TexLayer.Snow,
  TexLayer.Snow,
  TexLayer.Snow,
  TexLayer.Snow,
  TexLayer.Snow,
]);

export function getBlockFaceTexture(block: BlockId, face: FaceId): number {
  assert(block >= 0 && block < 6, `Invalid block ID: ${block}`);
  assert(face >= 0 && face < 6, `Invalid face ID: ${face}`);

  return BLOCK_FACE_TEXTURES[block * 6 + face]!;
}
