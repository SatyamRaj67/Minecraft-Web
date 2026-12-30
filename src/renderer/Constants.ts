export const enum RenderResource {
  SWAPCHAIN = "Swapchain",
  GBUFFER_ALBEDO = "gbuffer_albedo",
  GBUFFER_NORMAL = "gbuffer_normal",
  GBUFFER_DEPTH = "gbuffer_depth",
  GBUFFER_WIREFRAME = "gbuffer_wireframe",
  GBUFFER_SELECTION = "gbuffer_selection",
  LIT_COLOR = "lit_color",
  SHADOW_MAP = "shadow_map",
}

export const enum DebugMode {
  ALBEDO = 0,
  DEPTH = 1,
  WIREFRAME = 2,
  NORMAL = 3,
  AO = 4,
  LIT = 5,
  SHADOW = 6,
  SELECTION = 7,
}

export const enum GeometryGroup {
  FRAME = 0,
  MATERIAL = 1,
  OBJECT = 2,
}

export const enum GeometryFrameBinding {
  UNIFORMS = 0,
}

export const enum GeometryMaterialBinding {
  SAMPLER = 0,
  ALBEDO = 1,
}

export const enum GeometryObjectBinding {
  UNIFORMS = 0,
}

export const enum WireframeGroup {
  FRAME = 0,
  OBJECT = 1,
  DEPTH = 2,
}

export const enum WireframeFrameBinding {
  UNIFORMS = 0,
}

export const enum WireframeObjectBinding {
  UNIFORMS = 0,
}

export const enum WireframeDepthBinding {
  TEXTURE = 0,
}

export const enum DebugGroup {
  SETTINGS = 0,
  INPUTS = 1,
}

export const enum DebugSettingsBinding {
  UNIFORMS = 0,
}

export const enum DebugInputBinding {
  SAMPLER = 0,
  ALBEDO = 1,
  NORMAL = 2,
  DEPTH = 3,
  WIREFRAME = 4,
  LIT = 5,
  SHADOW = 6,
  SELECTION = 7,
}

export const enum TerrainAttribute {
  POSITION_LOCATION = 0,
  TEXCOORD_LOCATION = 1,
  PACKED_NL_LOCATION = 2,
}

export const enum TerrainVertexLayout {
  POSITION_OFFSET_BYTES = 0,
  TEXCOORD_OFFSET_BYTES = 12,
  PACKED_NL_OFFSET_BYTES = 20,
  STRIDE_BYTES = 24,
}

export const WIRE_FRAME_SAMPLE_COUNT = 4;
