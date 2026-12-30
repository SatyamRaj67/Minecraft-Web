struct FrameUniforms {
    viewMatrix: mat4x4<f32>,
    projectionMatrix: mat4x4<f32>,
}

struct SelectionUniforms {
    blockPosition: vec3<f32>,
    _padding: f32,
    color: vec4<f32>,
}

@group(0) @binding(0)
var<uniform> uFrame: FrameUniforms;
@group(1) @binding(0)
var<uniform> uSelection: SelectionUniforms;

struct VertIn {
    @location(0) localPos: vec3<f32>,
}

struct VertOut {
    @builtin(position) position: vec4<f32>,
}

@vertex
fn vs_main(input: VertIn) -> VertOut {
    var out: VertOut;

    let worldPosition = input.localPos + uSelection.blockPosition;

    var viewPosition = uFrame.viewMatrix * vec4<f32>(worldPosition, 1.0);
    // Slight scale down to avoid z-fighting with the block itself
    viewPosition = vec4f(viewPosition.xyz * 0.9999, 1.0);

    out.position = uFrame.projectionMatrix * viewPosition;
    return out;
}

struct FragIn {
    @builtin(position) position: vec4<f32>,
}

struct FragOut {
    @location(0) color: vec4<f32>,
}

@fragment
fn fs_main(input: FragIn) -> FragOut {
    var out: FragOut;
    out.color = uSelection.color;
    return out;
}