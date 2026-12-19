@group(0) @binding(0)
var<uniform> lightViewProj: mat4x4<f32>;
@group(1) @binding(0)
var<uniform> modelMatrix: mat4x4<f32>;

struct VertIn {
    @location(0) position: vec3<f32>,
}

struct VertOut {
    @builtin(position) pos: vec4<f32>,
}

@vertex
fn vs_main(input: VertIn) -> VertOut {
    var output: VertOut;

    output.pos = lightViewProj * modelMatrix * vec4<f32>(input.position, 1.0);

    return output;
}

// No Need for a fragment shader since we are only writing to the depth buffer