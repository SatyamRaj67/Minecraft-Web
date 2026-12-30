// === Debug Modes to look for ===
// default: Color View
// 1u: Depth View
// 2u: Wireframe View
// 3u: Normal View
// 4u: AO View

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
var uNormal: texture_2d<f32>;
@group(1) @binding(3)
var uDepth: texture_depth_2d;
@group(1) @binding(4)
var uWireframe: texture_2d<f32>;
@group(1) @binding(5)
var uLit: texture_2d<f32>;
@group(1) @binding(6)
var uShadow: texture_depth_2d;
@group(1) @binding(7)
var uSelection: texture_2d<f32>;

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

fn linearizeDepth(d: f32, near: f32, far: f32) -> f32 {
    return (near * far) / (far - d * (far - near));
}

fn sampleLinearDepth(pixel: vec2<i32>, dims: vec2<i32>) -> f32 {
    let p = clamp(pixel, vec2<i32>(0, 0), dims - vec2<i32>(1, 1));
    let d = textureLoad(uDepth, p, 0);
    return linearizeDepth(d, uDebug.near, uDebug.far);
}

@fragment
fn fs_main(input: FragIn) -> FragOut {
    var output: FragOut;

    switch uDebug.mode {
        case 0u { output.color = vec4f(textureSample(uAlbedo, uSampler, input.uv).xyz, 1.0); }
        case 1u {
            // I wanted this to look cool so
            // ! AI generate code only for 1u (Depth Visualization)
            let depthDims = vec2<i32>(textureDimensions(uDepth));
            let pixel = clamp(
                    vec2<i32>(input.uv * vec2<f32>(depthDims)),
                    vec2<i32>(0, 0),
                    depthDims - vec2<i32>(1, 1),
                );

            let rawDepth = textureLoad(uDepth, pixel, 0);

            if rawDepth >= 0.99999 {
                // Clean dark background for empty sky
                output.color = vec4f(0.05, 0.06, 0.08, 1.0);
            } else {
                let dC = linearizeDepth(rawDepth, uDebug.near, uDebug.far);
                let dL = sampleLinearDepth(pixel + vec2<i32>(-1, 0), depthDims);
                let dR = sampleLinearDepth(pixel + vec2<i32>(1, 0), depthDims);
                let dU = sampleLinearDepth(pixel + vec2<i32>(0, -1), depthDims);
                let dD = sampleLinearDepth(pixel + vec2<i32>(0, 1), depthDims);

                // 1. Logarithmic depth remapping so nearby blocks show clear gradients
                let logT = log2(dC / uDebug.near + 1.0) / log2(uDebug.far / uDebug.near + 1.0);
                let baseGray = vec3f(1.0 - clamp(logT, 0.0, 1.0));

                // 2. Second derivative of 1/z: 0 on flat faces, spikes on corners & silhouettes
                // Scale both axes by height * 0.5 so horizontal and vertical edges match aspect ratio
                let scale = f32(depthDims.y) * 0.5;
                let lapX = abs(dC / dL + dC / dR - 2.0) * scale;
                let lapY = abs(dC / dU + dC / dD - 2.0) * scale;
                let edge = max(lapX, lapY);

                let crease = smoothstep(0.45, 1.4, edge); // Inner 90° cuboid edges
                let silhouette = smoothstep(4.0, 10.0, edge); // Outer cuboid borders

                let creaseColor = vec3f(0.1, 0.1, 0.1);
                let borderColor = vec3f(0.1, 0.1, 0.1);

                var col = mix(baseGray, creaseColor, crease * 0.8);
                col = mix(col, borderColor, silhouette);
                output.color = vec4f(col, 1.0);
            }
        }
        case 2u { output.color = textureSample(uWireframe, uSampler, input.uv); }
        case 3u {
            let normal = textureSample(uNormal, uSampler, input.uv);
            let color = vec4f(mix(vec3f(0.1, 0.1, 0.1), normal.rgb, normal.a), 1.0);
            output.color = color;
        }
        case 4u {
            let ao = textureSampleLevel(uAlbedo, uSampler, input.uv, 0.0).a;
            let depthDims = vec2i(textureDimensions(uDepth));
            let pixel = clamp(
                    vec2i(input.uv * vec2f(depthDims)),
                    vec2i(0, 0),
                    depthDims - vec2i(1, 1),
                );
            let depth = textureLoad(uDepth, pixel, 0);

            output.color = select(
                    vec4f(vec3f(ao), 1.0),
                    vec4f(0.05, 0.06, 0.08, 1.0),
                    depth >= 0.99999,
                );
        }
        case 5u { output.color = textureSample(uLit, uSampler, input.uv); }
        case 6u {
            let shadowDims = vec2i(textureDimensions(uShadow));
            let pixel = clamp(
                    vec2i(input.uv * vec2f(shadowDims)),
                    vec2i(0, 0),
                    shadowDims - vec2i(1, 1),
                );
            let depth = textureLoad(uShadow, pixel, 0);
            output.color = select(
                    vec4f(vec3f(1.0 - depth), 1.0),
                    vec4f(0.05, 0.06, 0.08, 1.0),
                    depth >= 0.99999,
                );
        }
        case 7u {
            let sel = textureSample(uSelection, uSampler, input.uv);
            let bg = vec3f(0.05, 0.06, 0.08);
            output.color = vec4f(sel.rgb + bg * (1.0 - sel.a), 1.0);
        }
        default { output.color = vec4f(textureSample(uAlbedo, uSampler, input.uv).xyz, 1.0); }
    }

    if uDebug.mode != 6u && uDebug.mode != 7u {
        let sel = textureSample(uSelection, uSampler, input.uv);
        output.color = vec4f(sel.rgb + output.color.rgb * (1.0 - sel.a), 1.0);
    }

    return output;
}
