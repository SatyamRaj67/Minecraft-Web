struct FrameUniforms {
    viewMatrix: mat4x4<f32>,
    projectionMatrix: mat4x4<f32>,
}

struct ObjectUniforms {
    modelMatrix: mat4x4<f32>,
}

// --- GROUP 0: Core Per-draw Engine State---
@group(0) @binding(0)
var<uniform> uFrame: FrameUniforms;

// --- GROUP 1: Application-defined Shared State ---
@group(1) @binding(0)
var<uniform> uObject: ObjectUniforms;

// --- GROUP 2:  Lighting and Other Scene Invariants ---
@group(2) @binding(0)
var uDepth: texture_depth_2d;

// --- GROUP 3: Material Bindings ---

struct VertIn {
    @location(0) position: vec3<f32>,
}

struct VertOut {
    @builtin(position) position: vec4<f32>,
}

@vertex
fn vs_main(input: VertIn) -> VertOut {
    var output: VertOut;

    let worldPosition = uObject.modelMatrix * vec4<f32>(input.position, 1.0);
    output.position = uFrame.projectionMatrix * uFrame.viewMatrix * worldPosition;
    return output;
}

struct FragIn {
    @builtin(position) position: vec4<f32>,
}

struct FragOut {
    @location(0) color: vec4<f32>,
}

@fragment
fn fs_main(input: FragIn) -> FragOut {
    var output: FragOut;

    let dims = vec2i(textureDimensions(uDepth));
    let pixel = clamp(vec2i(input.position.xy), vec2i(0, 0), dims - vec2i(1, 1));
    let sceneDepth = textureLoad(uDepth, pixel, 0);

    let eps = max((1.0 - sceneDepth) * 0.005, 1e-6);
    let isVisisble = input.position.z <= sceneDepth + eps;

    let frontColor = vec3f(0.40, 0.90, 0.20);
    let backColor = vec3f(0.20, 0.45, 0.10);

    output.color = vec4f(select(backColor, frontColor, isVisisble), 1.0);

    return output;
}
