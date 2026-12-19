struct LightingUniforms {
    invViewProj: mat4x4<f32>, // offset 0  (floats 0..15)
    lightViewProj: mat4x4<f32>, // offset 64 (floats 16..31)

    cameraPosition: vec3<f32>, // offset 128 (floats 32..34)
    fogStart: f32, // offset 140 (float 35

    sunDir: vec3<f32>, // offset 144 (floats 36..38)
    fogEnd: f32, // offset 156 (float 39)

    sunColor: vec3<f32>, // offset 160 (floats 40..42)
    sunIntensity: f32, // offset 172 (float 43)

    skyColor: vec3<f32>, // offset 176 (floats 44..46)
    ambientIntensity: f32, // offset 188 (float 47)

    groundColor: vec3<f32>, // offset 192 (floats 48..50)
    aoStrength: f32, // offset 204 (float 51)

    shadowTexelSize: f32, // offset 208 (float 52)
    shadowNormalBias: f32, // offset 212 (float 53)
    shadowStrength: f32, // offset 216 (float 54)
    _pad0: f32, // offset 220 (float 55)
}

@group(0) @binding(0)
var<uniform> uLighting: LightingUniforms;

@group(1) @binding(0)
var gAlbedo: texture_2d<f32>;
@group(1) @binding(1)
var gNormal: texture_2d<f32>;
@group(1) @binding(2)
var gDepth: texture_depth_2d;
@group(1) @binding(3)
var gShadow: texture_depth_2d;
@group(1) @binding(4)
var shadowSampler: sampler_comparison;

struct VertIn {
    @builtin(vertex_index) vi: u32,
}

struct VertOut {
    @builtin(position) pos: vec4<f32>,
}

@vertex
fn vs_main(input: VertIn) -> VertOut {
    var output: VertOut;

    var positions = array<vec2<f32>, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));

    output.pos = vec4f(positions[input.vi], 0.0, 1.0);

    return output;
}

fn recreateWorldPos(pixelCoord: vec2<f32>, dims: vec2<f32>, depth: f32) -> vec3<f32> {
    let uv = pixelCoord / dims;

    let ndc = vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth, 1.0);
    let worldH = uLighting.invViewProj * ndc;
    return worldH.xyz / worldH.w;
}

// ! AI Generated Function, do not touch unless you know what you're doing
fn sampleShadowPCF(worldPos: vec3<f32>, N: vec3<f32>, NdotL: f32) -> f32 {
    // Faces turned away from the sun are already in self-shadow
    if NdotL <= 0.0 {
        return 0.0;
    }

    // Normal-offset bias scales up slightly at grazing angles to kill voxel self-shadowing
    let slopeBias = uLighting.shadowNormalBias * (1.0 + (1.0 - NdotL));
    let biasedPos = worldPos + N * slopeBias;

    let lightClip = uLighting.lightViewProj * vec4<f32>(biasedPos, 1.0);
    let lightNdc = lightClip.xyz / lightClip.w;

    // WebGPU NDC -> texture UV (flip Y)
    let uv = vec2<f32>(lightNdc.x * 0.5 + 0.5, 0.5 - lightNdc.y * 0.5);
    let compareDepth = lightNdc.z;

    // Outside the shadow frustum: fade smoothly to fully lit
    if uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || compareDepth <= 0.0
        || compareDepth >= 1.0 {
        return 1.0;
    }

    // 3x3 PCF kernel (each tap uses hardware 2x2 bilinear comparison)
    var visibility = 0.0;
    for(var y = -1; y <= 1; y++) {
        for(var x = -1; x <= 1; x++) {
            let offset = vec2<f32>(f32(x), f32(y)) * uLighting.shadowTexelSize;
            visibility += textureSampleCompareLevel(
                    gShadow,
                    shadowSampler,
                    uv + offset,
                    compareDepth,
                );
        }
    }
    visibility /= 9.0;

    // Fade out softly near the outer 10% border of the shadow frustum
    let edgeDist = max(abs(lightNdc.x), abs(lightNdc.y));
    let fade = smoothstep(0.9, 1.0, edgeDist);
    let litFactor = mix(visibility, 1.0, fade);

    return mix(1.0, litFactor, uLighting.shadowStrength);
}

struct FragIn {
    @builtin(position) pos: vec4<f32>,
}

struct FragOut {
    @location(0) color: vec4<f32>,
}

@fragment
fn fs_main(input: FragIn) -> FragOut {
    var output: FragOut;

    let coord = vec2<i32>(input.pos.xy);
    let depth = textureLoad(gDepth, coord, 0);

    // Sky Pixel Shader
    if depth >= 0.99999 {
        output.color = vec4<f32>(uLighting.skyColor, 1.0);
        return output;
    }

    // Albedo and AO
    let albedoAO = textureLoad(gAlbedo, coord, 0);
    let albedo = albedoAO.rgb;
    let ao = mix(1.0, albedoAO.a, uLighting.aoStrength);

    // Normal
    let normal = textureLoad(gNormal, coord, 0).rgb;
    let N = normalize(normal * 2.0 - 1.0);

    // Find the view vector and distance to camera
    let dims = vec2f(textureDimensions(gAlbedo));
    let worldPos = recreateWorldPos(input.pos.xy, dims, depth);
    let toCam = uLighting.cameraPosition - worldPos;
    let dist = length(toCam);
    let V = toCam / max(dist, 1e-5);

    // 1. Directional Sun
    // Lambertian Diffuse
    let L = normalize(uLighting.sunDir);
    let NdotL = max(dot(N, L), 0.0);
    let shadow = sampleShadowPCF(worldPos, N, NdotL);

    // Add Bleed
    let directAO = mix(1.0, ao, 0.25);
    let directLight = uLighting.sunColor * uLighting.sunIntensity * NdotL * directAO * shadow;

    // 2. Hemisphere Ambient Light
    let hemiFactor = N.y * 0.5 + 0.5;
    let hemiColor = mix(uLighting.groundColor, uLighting.skyColor, hemiFactor);
    let ambientLight = hemiColor * uLighting.ambientIntensity * ao;

    // 3. Subtle Light
    let H = normalize(L + V);
    let facingSun = select(0.0, 1.0, NdotL > 0.0);
    let spec = pow(max(dot(N, H), 0.0), 32.0) * 0.06 * facingSun * ao * shadow;

    var color = albedo * (directLight + ambientLight) + uLighting.sunColor * spec;
    // var color = albedo * (directLight + ambientLight);

    // 4. Distance fog
    let fogFactor = clamp(
            (dist - uLighting.fogStart) / max(uLighting.fogEnd - uLighting.fogStart, 1e-4),
            0.0,
            1.0,
        );

    color = mix(color, uLighting.skyColor, fogFactor);

    output.color = vec4f(color, 1.0);
    return output;
}
