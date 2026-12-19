// === Bind Group Slots ===
export const enum BindGroup {
  FRAME = 0, // Camera, time, environment — once per frame
  MATERIAL = 1, // Textures + material params — once per draw type
  OBJECT = 2, // Per-object transform, LOD — once per draw call
  DEBUG = 3, // Debug overlays — DEV only
}

// === Frame Bind Group (group 0) Bindings
export const enum FrameBinding {
  CAMERA_UBO = 0, // mat4 view, proj, viewProj, invProj; vec3 pos; float time
  LIGHTING_UBO = 1, // Sun direction, color, ambient, fog params
  SHADOW_MAP = 2, // texture_depth_2d_array (CSM cascades)
  SHADOW_SAMPLER = 3, // comparison sampler for PCF
  SKY_LUT = 4, // Precomputed sky LUT texture
}

// === Material Bind Group (group 1) Bindings ===
export const enum MaterialBinding {
  ATLAS_SAMPLER = 0, // Point sampler (pixel-art textures need no filtering)
  ALBEDO_ATLAS = 1, // texture_2d<f32> — block texture atlas
  NORMAL_ATLAS = 2, // texture_2d<f32> — normal map atlas (optional)
  MATERIAL_UBO = 3, // Per-material scalar params (roughness, metallic, etc.)
}

// === Object Bind Group (group 2) Bindings ===
export const enum ObjectBinding {
  MODEL_UBO = 0, // mat4 model, mat4 normalMatrix
  INSTANCE_BUFFER = 1, // storage buffer for instanced rendering
}

// === Depth / Target Formats ===
export const GPU_DEPTH_FORMAT = "depth24plus" as const;
export const GPU_COLOR_FORMAT = "rgba16float" as const; // HDR G-buffer
export const GPU_NORMAL_FORMAT = "rgba8unorm" as const;
export const GPU_SHADOW_FORMAT = "depth32float" as const;

// === Chunk Constants ===
export const CHUNK_SIZE_X = 16;
export const CHUNK_SIZE_Y = 16;
export const CHUNK_SIZE_Z = 16;
export const CHUNK_VOLUME = CHUNK_SIZE_X * CHUNK_SIZE_Y * CHUNK_SIZE_Z;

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
