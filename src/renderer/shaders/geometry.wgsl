struct FrameUniforms {
    viewMatrix: mat4x4<f32>,
    projectionMatrix: mat4x4<f32>,
}

struct ObjectUniforms {
    modelMatrix: mat4x4<f32>,
}

@group(0) @binding(0)
var<uniform> uFrame: FrameUniforms;

@group(1) @binding(0)
var uSample: sampler;
@group(1) @binding(1)
var uTexture: texture_2d_array<f32>;

@group(2) @binding(0)
var<uniform> uObject: ObjectUniforms;

struct VertIn {
    @location(0) position: vec3<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) packed: u32, // Packed data (AO + face)
}

struct VertOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) ao: f32,
    @interpolate(flat)
    @location(3) texId: u32, // Texture ID for texture array
}

// This should match the same from the mesher.
// Update the mesher as well if you ever try touching this shit.
const FACE_NORMALS = array<vec3<f32>, 6>(
        vec3f(0.0, 0.0, 1.0), // 0: Front  (+Z)
        vec3f(0.0, 1.0, 0.0), // 1: Up     (+Y)
        vec3f(-1.0, 0.0, 0.0), // 2: Left   (-X)
        vec3f(1.0, 0.0, 0.0), // 3: Right  (+X)
        vec3f(0.0, -1.0, 0.0), // 4: Bottom (-Y)
        vec3f(0.0, 0.0, -1.0), // 5: Back   (-Z)
    );

@vertex
fn vs_main(input: VertIn) -> VertOut {
    var output: VertOut;
    let worldPosition = vec4f(input.position, 1.0);

    // === Geometry ===
    output.position = uFrame.projectionMatrix * uFrame.viewMatrix * uObject.modelMatrix
        * worldPosition;
    output.uv = input.uv;

    // === Normals ===
    let faceId = input.packed & 0x7u;
    output.normal = FACE_NORMALS[faceId];

    // === AO ===
    let ao = (input.packed >> 3u) & 0x3u;
    output.ao = f32(ao) / 3.0; // Normalize AO to [0, 1] range

    // === Texture ID ===
    let texId = (input.packed >> 5u) & 0xfffu;
    output.texId = texId;

    return output;
}

struct FragIn {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) ao: f32,
    @interpolate(flat)
    @location(3) texId: u32,
}

struct FragOut {
    @location(0) albedo: vec4<f32>,
    @location(1) normal: vec4<f32>,
}

@fragment
fn fs_main(input: FragIn) -> FragOut {
    var output: FragOut;

    let texColor = textureSample(uTexture, uSample, input.uv, input.texId);

    // Another Optimization step, storing a single AO into the alpha channel.
    output.albedo = vec4f(texColor.rgb, input.ao);
    // Normalize maps from [-1, 1] and we use this formula to convert it to [0, 1] for storage in the texture.
    output.normal = vec4f(normalize(input.normal) * 0.5 + 0.5, 1.0);

    return output;
}
