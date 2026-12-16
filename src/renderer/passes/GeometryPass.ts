import { Logger } from "../../debug/Logger";
import { GPU_COLOR_FORMAT, GPU_DEPTH_FORMAT } from "../../gpu/gpuLimits";
import type { RenderPass } from "./RenderPass";
import geometryWGSLModule from "../shaders/geometry.wgsl?raw";
import type Timestamp from "../Timestamp";

export class GeometryPass implements RenderPass {
  readonly name = "GeometryPass";
  lastDrawCallCount = 0;

  private device!: GPUDevice;
  private pipeline!: GPURenderPipeline;

  private frameBindGroup!: GPUBindGroup;
  private objectBindGroup!: GPUBindGroup;
  private materialBindGroup!: GPUBindGroup;

  private vertexBuffer: GPUBuffer | null = null;
  private indexBuffer: GPUBuffer | null = null;
  private indexCount: number = 0;

  private timestamp!: Timestamp;

  onInit(
    device: GPUDevice,
    _format: GPUTextureFormat,
    timestamp: Timestamp,
  ): void {
    this.device = device;
    this.pipeline = this.buildPipeline(device);
    this.timestamp = timestamp;

    Logger.info(this.name + " initialized");
  }

  getPipeline(): GPURenderPipeline {
    return this.pipeline;
  }

  onResize(_w: number, _h: number): void {}

  setBindGroups(
    frameBindGroup: GPUBindGroup,
    objectBindGroup: GPUBindGroup,
    materialBindGroup: GPUBindGroup,
  ): void {
    this.frameBindGroup = frameBindGroup;
    this.objectBindGroup = objectBindGroup;
    this.materialBindGroup = materialBindGroup;
  }

  setMesh(
    vertexBuffer: GPUBuffer,
    indexBuffer: GPUBuffer,
    indexCount: number,
  ): void {
    this.vertexBuffer = vertexBuffer;
    this.indexBuffer = indexBuffer;
    this.indexCount = indexCount;
  }

  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void {
    const albedoView = resources.get("gbuffer_albedo");
    const depthView = resources.get("gbuffer_depth");

    if (!albedoView || !depthView) {
      Logger.error(this.name + ": missing required resource views");
      return;
    }

    const renderPassDescriptor: GPURenderPassDescriptor = {
      label: this.name,
      colorAttachments: [
        {
          view: albedoView,
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0.53, g: 0.81, b: 0.98, a: 1.0 },
        },
      ],
      depthStencilAttachment: {
        view: depthView,
        depthClearValue: 1.0,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
    };

    const pass = this.timestamp.beginRenderPass(encoder, renderPassDescriptor);
    pass.setPipeline(this.pipeline);

    pass.setBindGroup(0, this.frameBindGroup);
    pass.setBindGroup(1, this.objectBindGroup);
    pass.setBindGroup(3, this.materialBindGroup);

    pass.setVertexBuffer(0, this.vertexBuffer);
    pass.setIndexBuffer(this.indexBuffer!, "uint16");
    pass.drawIndexed(this.indexCount);
    pass.end();
  }

  onDestroy(): void {}

  //   === Private Helper ===
  private buildPipeline(device: GPUDevice): GPURenderPipeline {
    const shaderModule = device.createShaderModule({
      label: `${this.name} Shader Module`,
      code: geometryWGSLModule,
    });

    return device.createRenderPipeline({
      label: `${this.name} Pipeline`,
      layout: "auto",
      vertex: {
        module: shaderModule,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: 5 * Float32Array.BYTES_PER_ELEMENT, // 5 floats per vertex (position + texcoord)
            attributes: [
              {
                shaderLocation: 0,
                offset: 0,
                format: "float32x3", // position
              },
              {
                shaderLocation: 1,
                offset: 3 * Float32Array.BYTES_PER_ELEMENT,
                format: "float32x2", // texcoord
              },
            ],
          },
        ],
      },
      fragment: {
        module: shaderModule,
        entryPoint: "fs_main",
        targets: [{ format: GPU_COLOR_FORMAT }],
      },
      depthStencil: {
        format: GPU_DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: "less",
      },
      primitive: {
        topology: "triangle-list",
      },
    });
  }
}
