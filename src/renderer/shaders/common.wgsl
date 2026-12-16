struct GlobalUniforms {
    modelMatrix: mat4x4<f32>,
    viewMatrix: mat4x4<f32>,
    projectionMatrix: mat4x4<f32>,
}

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
var<uniform> uGlobals: GlobalUniforms;

// --- GROUP 1: Application-defined Shared State ---
@group(1) @binding(0)
var<uniform> uDebug: DebugUniforms;

// --- GROUP 2:  Lighting and Other Scene Invariants ---

// --- GROUP 3: Material Bindings ---
@group(3) @binding(0)
var ourSample: sampler;
@group(3) @binding(1)
var ourTexture: texture_2d<f32>;

fn linearizeDepth(z: f32, near: f32, far: f32) -> f32 {
    let dist = (near * far) / (far - z * (far - near));
    return clamp(dist / far, 0.0, 1.0);
}

// 32 Bits - 5X, 5Y, 5Z, 7T, 5Lx, 5Lz
// ! NOT IMPLEMENTED YET!!
// Lx and Lz will be used for binary greedy meshing, but for now we will just use them as padding to make the vertex size 32 bits
struct VertIn {
    @location(0) position: vec3<f32>,
    @location(1) texcoord: vec2<f32>,
}

struct VertOut {
    @builtin(position) position: vec4<f32>,
    @location(0) texcoord: vec2<f32>,
}

@vertex
fn vs_main(input: VertIn) -> VertOut {
    var output: VertOut;
    let worldPosition = vec4f(input.position, 1.0);
    output.position = uGlobals.projectionMatrix * uGlobals.viewMatrix * uGlobals.modelMatrix
        * worldPosition;
    output.texcoord = input.texcoord;

    return output;
}

struct FragIn {
    @builtin(position) position: vec4<f32>,
    @location(0) texcoord: vec2<f32>,
}

struct FragOut {
    @location(0) color: vec4<f32>,
}

@fragment
fn fs_main(input: FragIn) -> FragOut {
    var output: FragOut;

    switch uDebug.mode {
        case 1u {
            let d = linearizeDepth(input.position.z, uDebug.near, uDebug.far);
            output.color = vec4f(vec3f(1.0 - d), 1.0);
        }
        case 2u {
            let edge = 0.04;
            let isBorder =
                input.texcoord.x < edge || input.texcoord.x > 1.0 - edge || input.texcoord.y < edge
                || input.texcoord.y > 1.0 - edge;
            output.color = select(
                    vec4f(0.0, 0.0, 0.0, 1.0),
                    textureSample(ourTexture, ourSample, input.texcoord),
                    isBorder,
                );
        }
        default { output.color = textureSample(ourTexture, ourSample, input.texcoord); }
    }
    return output;
}
