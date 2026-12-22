// === Depth / Target Formats ===
export const GPU_DEPTH_FORMAT = "depth24plus" as const;
export const GPU_COLOR_FORMAT = "rgba16float" as const; // HDR G-buffer
export const GPU_NORMAL_FORMAT = "rgba8unorm" as const;
export const GPU_SHADOW_FORMAT = "depth32float" as const;

// === Chunk Constants ===
export const CHUNK_SHIFT = 5; // 2^5 = 32
export const CHUNK_SIZE = 1 << CHUNK_SHIFT; // 32
export const CHUNK_MASK = CHUNK_SIZE - 1; // 31
export const CHUNK_AREA = CHUNK_SIZE * CHUNK_SIZE; // 1024 (1 << 10)
export const CHUNK_VOLUME = CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE; // 32768

export const CHUNK_SIZE_X = 32;
export const CHUNK_SIZE_Y = 32;
export const CHUNK_SIZE_Z = 32;

// === Terrain Vertex Format ===
export const FLOATS_PER_VERTEX = 6;
/**
 * * Terrain vertex stride: 28 bytes = 6 × float32
 * - [px, py, pz]     float32×3 = 12 bytes   (location 0)
 * - [u,  v ]         float32×2 =  8 bytes   (location 1)
 * - [packedNL]       uint32×1  =  4 bytes   (location 2) — normal idx | light
 */
export const TERRAIN_VERTEX_STRIDE_BYTES =
  FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT; // 24 bytes
