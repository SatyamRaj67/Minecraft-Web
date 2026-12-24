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

    var viewPos = uFrame.viewMatrix * uObject.modelMatrix * vec4<f32>(input.position, 1.0);
    viewPos = vec4<f32>(viewPos.xyz * 0.999, 1.0);
    output.position = uFrame.projectionMatrix * viewPos;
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

    output.color = vec4<f32>(0.4, 0.9, 0.2, 1.0);

    return output;
}
