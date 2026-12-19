import type { Mat4, Vec3 } from "wgpu-matrix";
import type Timestamp from "../Timestamp";
import { createUniformBuffer, type GpuBuffer } from "../../gpu/gpuBuffer";
import { Logger } from "../../debug/Logger";
import { RenderResource } from "../Constants";
import LightingWGSLModule from "../shaders/lighting.wgsl?raw";
import type { RenderPass } from "./RenderPass";
import { SHADOW_MAP_SIZE } from "./ShadowPass";

const LIGHTING_UNIFORM_BYTES = 224; // 56 floats

export interface LightingParams {
  invViewProj: Mat4;
  lightViewProj: Mat4;
  cameraPosition: Vec3 | readonly [number, number, number];
  sunDir?: readonly [number, number, number];
  sunColor?: readonly [number, number, number];
  sunIntensity?: number;
  skyColor?: readonly [number, number, number];
  groundColor?: readonly [number, number, number];
  ambientIntensity?: number;
  aoStrength?: number;
  fogStart?: number;
  fogEnd?: number;
  shadowNormalBias?: number;
  shadowStrength?: number;
}

export class LightingPass implements RenderPass {
  readonly name = "LightingPass";
  lastDrawCallCount = 0;

  private device!: GPUDevice;
  private timestamp!: Timestamp;
  private pipeline!: GPURenderPipeline;

  private uniformBuffer!: GpuBuffer;
  private uniformBindGroup!: GPUBindGroup;
  private readonly uniformData = new Float32Array(LIGHTING_UNIFORM_BYTES / 4);

  //   Cached G-buffer bind group
  private gbufferBindGroup: GPUBindGroup | null = null;
  private cachedAlbedo: GPUTextureView | null = null;
  private cachedNormal: GPUTextureView | null = null;
  private cachedDepth: GPUTextureView | null = null;
  private cachedShadow: GPUTextureView | null = null;
  private shadowSampler!: GPUSampler;

  onInit(
    device: GPUDevice,
    format: GPUTextureFormat,
    timestamp: Timestamp,
  ): void {
    this.device = device;
    this.timestamp = timestamp;
    this.pipeline = this.buildPipeline(device, format);

    this.uniformBuffer = createUniformBuffer(
      device,
      LIGHTING_UNIFORM_BYTES,
      `${this.name} Uniform Buffer`,
    );

    this.uniformBindGroup = device.createBindGroup({
      label: `${this.name} Uniform Bind Group`,
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        {
          binding: 0,
          resource: { buffer: this.uniformBuffer.buffer },
        },
      ],
    });

    this.shadowSampler = device.createSampler({
      label: `${this.name} Shadow Sampler`,
      compare: "less",
      magFilter: "linear",
      minFilter: "linear",
    });

    Logger.info(`${this.name} initialized`);
  }

  getPipeline(): GPURenderPipeline {
    return this.pipeline;
  }

  onResize(_w: number, _h: number): void {
    // Transient textures are recreated on resize;
    // invalidate cached bind group
    this.gbufferBindGroup = null;
    this.cachedAlbedo = null;
    this.cachedNormal = null;
    this.cachedDepth = null;
    this.cachedShadow = null;
  }

  setUniforms(params: LightingParams): void {
    const d = this.uniformData;
    const sunDir = params.sunDir ?? [0.45, 0.8, 0.35];
    const sunColor = params.sunColor ?? [1.0, 1.0, 1.0];
    const skyColor = params.skyColor ?? [0.5, 0.7, 1.0];
    const groundColor = params.groundColor ?? [0.2, 0.2, 0.2];

    // offset 0..15: invViewProj (mat4)
    d.set(params.invViewProj, 0);
    // offset 16..31: lightViewProj (mat4)
    d.set(params.lightViewProj, 16);

    // offset 32..35: cameraPos + fogStart
    d[32] = params.cameraPosition[0];
    d[33] = params.cameraPosition[1];
    d[34] = params.cameraPosition[2];
    d[35] = params.fogStart ?? 120.0;

    // offset 36..39: sunDir + fogEnd
    d[36] = sunDir[0];
    d[37] = sunDir[1];
    d[38] = sunDir[2];
    d[39] = params.fogEnd ?? 280.0;

    // offset 40..43: sunColor + sunIntensity
    d[40] = sunColor[0];
    d[41] = sunColor[1];
    d[42] = sunColor[2];
    d[43] = params.sunIntensity ?? 1.0;

    // offset 44..47: skyColor + ambientIntensity
    d[44] = skyColor[0];
    d[45] = skyColor[1];
    d[46] = skyColor[2];
    d[47] = params.ambientIntensity ?? 0.5;

    // offset 48..51: groundColor + aoStrength
    d[48] = groundColor[0];
    d[49] = groundColor[1];
    d[50] = groundColor[2];
    d[51] = params.aoStrength ?? 1.0;

    // offset 52: shadowTexelSize = 1.0 / SHADOW_MAP_SIZE
    d[52] = 1.0 / SHADOW_MAP_SIZE;
    // offset 53: shadowNormalBias
    d[53] = params.shadowNormalBias ?? 0.02;
    // offset 54: shadowStrength
    d[54] = params.shadowStrength ?? 1.0;
    // offset 55: padding
    d[55] = 0.0;

    this.uniformBuffer.write(this.device, d);
  }

  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void {
    const albedoView = resources.get(RenderResource.GBUFFER_ALBEDO);
    const normalView = resources.get(RenderResource.GBUFFER_NORMAL);
    const depthView = resources.get(RenderResource.GBUFFER_DEPTH);
    const shadowView = resources.get(RenderResource.SHADOW_MAP);
    const litView = resources.get(RenderResource.LIT_COLOR);

    if (!albedoView || !normalView || !depthView || !shadowView || !litView) {
      Logger.error(`${this.name}: missing required resource views`);
      return;
    }

    this.lastDrawCallCount = 0;

    if (
      !this.gbufferBindGroup ||
      albedoView !== this.cachedAlbedo ||
      normalView !== this.cachedNormal ||
      depthView !== this.cachedDepth ||
      shadowView !== this.cachedShadow
    ) {
      this.cachedAlbedo = albedoView;
      this.cachedNormal = normalView;
      this.cachedDepth = depthView;
      this.cachedShadow = shadowView;
      this.gbufferBindGroup = this.device.createBindGroup({
        label: `${this.name} G-buffer Bind Group`,
        layout: this.pipeline.getBindGroupLayout(1),
        entries: [
          {
            binding: 0,
            resource: albedoView,
          },
          {
            binding: 1,
            resource: normalView,
          },
          {
            binding: 2,
            resource: depthView,
          },
          {
            binding: 3,
            resource: shadowView,
          },
          {
            binding: 4,
            resource: this.shadowSampler,
          },
        ],
      });
    }

    const descriptor: GPURenderPassDescriptor = {
      label: `${this.name} Render Pass`,
      colorAttachments: [
        {
          view: litView,
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
        },
      ],
    };

    const pass = this.timestamp.beginRenderPass(encoder, descriptor, this.name);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.uniformBindGroup);
    pass.setBindGroup(1, this.gbufferBindGroup);
    pass.draw(3);
    pass.end();

    this.lastDrawCallCount++;
  }

  onDestroy(): void {
    this.uniformBuffer?.destroy();
    this.gbufferBindGroup = null;
  }

  private buildPipeline(
    device: GPUDevice,
    format: GPUTextureFormat,
  ): GPURenderPipeline {
    const shaderModule = device.createShaderModule({
      label: `${this.name} Shader Module`,
      code: LightingWGSLModule,
    });

    return device.createRenderPipeline({
      label: `${this.name} Pipeline`,
      layout: "auto",
      vertex: {
        module: shaderModule,
        entryPoint: "vs_main",
      },
      fragment: {
        module: shaderModule,
        entryPoint: "fs_main",
        targets: [{ format: format }],
      },
      primitive: {
        topology: "triangle-list",
        cullMode: "none",
      },
    });
  }
}
