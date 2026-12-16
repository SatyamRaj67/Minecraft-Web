import { Logger } from "../../debug/Logger";
import type Timestamp from "../Timestamp";
import type { RenderPass } from "./RenderPass";
import debugWGSLModule from "../shaders/debug.wgsl?raw";
import { createUniformBuffer, GpuBuffer } from "../../gpu/gpuBuffer";

export class DebugPass implements RenderPass {
  readonly name = "DebugPass";

  private device!: GPUDevice;

  private pipeline!: GPURenderPipeline;

  private debugBuffer!: GpuBuffer;
  private debugBindGroup!: GPUBindGroup;
  private mode = 0;

  onInit(
    device: GPUDevice,
    _format: GPUTextureFormat,
    _timestamp: Timestamp,
  ): void {
    this.device = device;
    this.pipeline = this.buildPipeline(device, _format);

    this.debugBuffer = createUniformBuffer(
      device,
      16,
      "Debug Pass Settings UBO",
    );
    this.debugBindGroup = device.createBindGroup({
      label: "Debug Pass Bind Group",
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        {
          binding: 0,
          resource: { buffer: this.debugBuffer.buffer },
        },
      ],
    });
    this.setMode(0);

    Logger.info(this.name + " initialized");
  }

  getPipeline(): GPURenderPipeline {
    return this.pipeline;
  }

  onResize(_w: number, _h: number): void {}

  setMode(mode: number): void {
    if (mode === this.mode) return;
    // if (this.debugBuffer.buffer) return;

    this.mode = mode;

    const data = new ArrayBuffer(16);
    new Uint32Array(data)[0] = mode; // mode
    new Float32Array(data)[1] = 0.1; // near
    new Float32Array(data)[2] = 1000.0; // far
    new Float32Array(data)[3] = 0; // padding

    this.device.queue.writeBuffer(this.debugBuffer.buffer, 0, data);
  }

  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void {
    const swapchainView = resources.get("swapchain");
    const albedoView = resources.get("gbuffer_albedo");
    const depthView = resources.get("gbuffer_depth");

    if (!swapchainView || !albedoView || !depthView) {
      Logger.error("DebugPass: missing required resource views");
      return;
    }

    const textureBindGroup = this.device.createBindGroup({
      label: "Debug Pass Texture Bind Group",
      layout: this.pipeline.getBindGroupLayout(1),
      entries: [
        { binding: 0, resource: albedoView },
        { binding: 1, resource: depthView },
      ],
    });

    const renderPassDescriptor: GPURenderPassDescriptor = {
      label: this.name,
      colorAttachments: [
        {
          view: swapchainView,
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0, g: 0, b: 0, a: 1.0 },
        },
      ],
    };

    const pass = encoder.beginRenderPass(renderPassDescriptor);
    pass.setPipeline(this.pipeline);

    pass.setBindGroup(0, this.debugBindGroup);
    pass.setBindGroup(1, textureBindGroup);

    pass.draw(3);
    pass.end();
  }

  onDestroy(): void {
    this.debugBuffer.destroy();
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
