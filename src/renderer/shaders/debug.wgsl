// === Debug Modes to look for ===
// default: Color View
// 1u: Depth View
// 2u: Wireframe View
// 3u: AO View
// 4u: UV View

struct DebugUniforms {
    mode: u32,
    near: f32,
    far: f32,
    _pad: f32,
}
// --- GROUP 0: Core Per-draw Engine State---
@group(0) @binding(0)
var<uniform> uDebug: DebugUniforms;

// --- GROUP 1: Application-defined Shared State ---
@group(1) @binding(0)
var uSampler: sampler;
@group(1) @binding(1)
var uAlbedo: texture_2d<f32>;
@group(1) @binding(2)
var uDepth: texture_depth_2d;
@group(1) @binding(3)
var uWireframe: texture_2d<f32>;

// --- GROUP 2:  Lighting and Other Scene Invariants ---
// --- GROUP 3: Material Bindings ---

struct VertIn {
    @builtin(vertex_index) vi: u32,
}

struct VertOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
}

@vertex
fn vs_main(input: VertIn) -> VertOut {
    var output: VertOut;

    // This is a very special technique in 3D Rendering, where you render just 3 vertices, which will engulf the whole screen, but the thing is that, As it is, 3 times the width and 3 times the height, technically, the whole screen is inside this, and thus is being currently rendered without using any extra effects.
    let positions = array<vec2<f32>, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));

    output.position = vec4f(positions[input.vi], 0.0, 1.0);
    output.uv = vec2f(positions[input.vi].x * 0.5 + 0.5, 0.5 - positions[input.vi].y * 0.5);

    return output;
}

struct FragIn {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
}

struct FragOut {
    @location(0) color: vec4<f32>,
}

@fragment
fn fs_main(input: FragIn) -> FragOut {
    var output: FragOut;

    switch uDebug.mode {
        case 0u { output.color = textureSample(uAlbedo, uSampler, input.uv); }
        case 1u {
            let depthDims = textureDimensions(uDepth);
            let pixel = clamp(
                    vec2<i32>(input.uv * vec2<f32>(depthDims)),
                    vec2<i32>(0, 0),
                    vec2<i32>(depthDims) - vec2<i32>(1, 1),
                );

            let depth = textureLoad(uDepth, pixel, 0);
            let distance = (uDebug.near * uDebug.far)
                / (uDebug.far - depth * (uDebug.far - uDebug.near));
            let gray = clamp((distance - uDebug.near) / (uDebug.far - uDebug.near), 0.0, 1.0);
            output.color = vec4f(vec3f(1 - gray), 1.0);
        }
        case 2u { output.color = textureSample(uWireframe, uSampler, input.uv); }
        default { output.color = textureSample(uAlbedo, uSampler, input.uv); }
    }

    return output;
}
