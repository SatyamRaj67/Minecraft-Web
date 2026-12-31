import { Logger } from "../../debug/Logger";
import type Timestamp from "../Timestamp";
import type { RenderPass } from "./RenderPass";
import debugWGSLModule from "../shaders/debug.wgsl?raw";
import { createUniformBuffer, GpuBuffer } from "../../gpu/gpuBuffer";
import {
  DebugGroup,
  DebugInputBinding,
  DebugMode,
  DebugSettingsBinding,
  RenderResource,
} from "../Constants";

export class DebugPass implements RenderPass {
  readonly name = "DebugPass";
  lastDrawCallCount = 0;

  private device!: GPUDevice;
  private timestamp!: Timestamp;
  private pipeline!: GPURenderPipeline;

  private outputs: Array<{ handle: string; mode: number }> = [];

  private debugBuffers = new Map<number, GpuBuffer>();
  private debugBindGroups = new Map<number, GPUBindGroup>();

  // === Caching ===
  private textureBindGroup: GPUBindGroup | null = null;
  private cachedViews: GPUTextureView[] = [];

  private linearSampler!: GPUSampler;

  onInit(
    device: GPUDevice,
    _format: GPUTextureFormat,
    timestamp: Timestamp,
  ): void {
    this.device = device;
    this.timestamp = timestamp;
    this.pipeline = this.buildPipeline(device, _format);

    this.linearSampler = device.createSampler({
      label: `${this.name} Linear Sampler`,
      magFilter: "linear",
      minFilter: "linear",
    });

    for (const mode of [
      DebugMode.ALBEDO,
      DebugMode.DEPTH,
      DebugMode.WIREFRAME,
      DebugMode.NORMAL,
      DebugMode.AO,
      DebugMode.LIT,
      DebugMode.SHADOW,
      DebugMode.SELECTION,
    ]) {
      const buffer = createUniformBuffer(device, 16, `Debug Mode ${mode}`);
      this.setMode(mode, buffer);
    }

    Logger.info(this.name + " initialized");
  }

  getPipeline(): GPURenderPipeline {
    return this.pipeline;
  }

  onResize(_w: number, _h: number): void {
    this.textureBindGroup = null;
    this.cachedViews.length = 0;
  }

  setMode(mode: number, buffer: GpuBuffer): void {
    const data = new ArrayBuffer(16);
    new Uint32Array(data)[0] = mode; // mode
    new Float32Array(data)[1] = 0.1; // near
    new Float32Array(data)[2] = 1000.0; // far
    new Float32Array(data)[3] = 0; // padding

    buffer.write(this.device, new Uint8Array(data));

    const bindGroup = this.device.createBindGroup({
      label: `Debug Pass Bind Group ${mode}`,
      layout: this.pipeline.getBindGroupLayout(DebugGroup.SETTINGS),
      entries: [
        {
          binding: DebugSettingsBinding.UNIFORMS,
          resource: { buffer: buffer.buffer },
        },
      ],
    });

    this.debugBuffers.set(mode, buffer);
    this.debugBindGroups.set(mode, bindGroup);
  }

  setOutputs(outputs: Array<{ handle: string; mode: number }>): void {
    this.outputs = [...outputs];
  }

  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void {
    const albedoView = resources.get(RenderResource.GBUFFER_ALBEDO);
    const normalView = resources.get(RenderResource.GBUFFER_NORMAL);
    const depthView = resources.get(RenderResource.GBUFFER_DEPTH);
    const wireframeView = resources.get(RenderResource.GBUFFER_WIREFRAME);
    const selectionView = resources.get(RenderResource.GBUFFER_SELECTION);
    const shadowView = resources.get(RenderResource.SHADOW_MAP);
    const litView = resources.get(RenderResource.LIT_COLOR);

    if (
      !albedoView ||
      !normalView ||
      !depthView ||
      !wireframeView ||
      !selectionView ||
      !shadowView ||
      !litView
    ) {
      Logger.error(`${this.name}: missing required resource views`);
      return;
    }

    const currentViews = [
      albedoView,
      normalView,
      depthView,
      wireframeView,
      selectionView,
      shadowView,
      litView,
    ];

    const viewsChanged =
      !this.textureBindGroup ||
      currentViews.some((v, i) => v !== this.cachedViews[i]);

    if (viewsChanged) {
      this.cachedViews = currentViews;

      this.textureBindGroup = this.device.createBindGroup({
        label: "Debug Pass Texture Bind Group",
        layout: this.pipeline.getBindGroupLayout(DebugGroup.INPUTS),
        entries: [
          {
            binding: DebugInputBinding.SAMPLER,
            resource: this.linearSampler,
          },
          { binding: DebugInputBinding.ALBEDO, resource: albedoView },
          { binding: DebugInputBinding.NORMAL, resource: normalView },
          { binding: DebugInputBinding.DEPTH, resource: depthView },
          { binding: DebugInputBinding.WIREFRAME, resource: wireframeView },
          { binding: DebugInputBinding.SELECTION, resource: selectionView },
          { binding: DebugInputBinding.LIT, resource: litView },
          { binding: DebugInputBinding.SHADOW, resource: shadowView },
        ],
      });
    }
    this.lastDrawCallCount = 0;

    for (const { handle, mode } of this.outputs) {
      const targetView = resources.get(handle);
      const debugBindGroup = this.debugBindGroups.get(mode);

      if (!targetView || !debugBindGroup) {
        Logger.error(
          `DebugPass: missing target view or bind group for handle '${handle}' and mode '${mode}'`,
        );
        continue;
      }

      const renderPassDescriptor: GPURenderPassDescriptor = {
        label: `${this.name}: ${handle}`,
        colorAttachments: [
          {
            view: targetView,
            loadOp: "clear",
            storeOp: "store",
            clearValue: { r: 0, g: 0, b: 0, a: 1.0 },
          },
        ],
      };

      const pass = this.timestamp.beginRenderPass(
        encoder,
        renderPassDescriptor,
        `Debug: ${handle}`,
      );
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, debugBindGroup);
      pass.setBindGroup(1, this.textureBindGroup!);
      pass.draw(3);
      pass.end();

      this.lastDrawCallCount++;
    }
  }

  onDestroy(): void {
    for (const buffer of this.debugBuffers.values()) {
      buffer.destroy();
    }
    this.debugBuffers.clear();
    this.debugBindGroups.clear();
    this.textureBindGroup = null;
    this.cachedViews.length = 0;
  }

  //   === Private Helper ===
  private buildPipeline(
    device: GPUDevice,
    format: GPUTextureFormat,
  ): GPURenderPipeline {
    const shaderModule = device.createShaderModule({
      label: `${this.name} Shader Module`,
      code: debugWGSLModule,
    });

    return (this.pipeline = device.createRenderPipeline({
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
      },
    }));
  }
}
