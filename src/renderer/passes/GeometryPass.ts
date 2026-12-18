import { Logger } from "../../debug/Logger";
import { GPU_COLOR_FORMAT, GPU_DEPTH_FORMAT } from "../../gpu/gpuLimits";
import type { RenderPass } from "./RenderPass";
import geometryWGSLModule from "../shaders/geometry.wgsl?raw";
import type Timestamp from "../Timestamp";
import { FLOATS_PER_VERTEX } from "../../core/world/Mesher";

export class GeometryPass implements RenderPass {
  readonly name = "GeometryPass";
  lastDrawCallCount = 0;
  lastTriangleCount = 0;

  private pipeline!: GPURenderPipeline;

  private frameBindGroup!: GPUBindGroup;
  private objectBindGroup!: GPUBindGroup;
  private materialBindGroup!: GPUBindGroup;

  private vertexBuffer: GPUBuffer | null = null;
  private indexBuffer: GPUBuffer | null = null;

  private timestamp!: Timestamp;

  onInit(
    _device: GPUDevice,
    _format: GPUTextureFormat,
    timestamp: Timestamp,
  ): void {
    this.pipeline = this.buildPipeline(_device);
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

  setMesh(vertexBuffer: GPUBuffer, indexBuffer: GPUBuffer): void {
    this.vertexBuffer = vertexBuffer;
    this.indexBuffer = indexBuffer;
  }

  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void {
    const albedoView = resources.get("gbuffer_albedo");
    const normalView = resources.get("gbuffer_normal");
    const depthView = resources.get("gbuffer_depth");

    if (
      !albedoView ||
      !normalView ||
      !depthView ||
      !this.vertexBuffer ||
      !this.indexBuffer
    ) {
      Logger.error(this.name + ": missing required resource views");
      return;
    }

    this.lastDrawCallCount = 0;
    this.lastTriangleCount = 0;

    const renderPassDescriptor: GPURenderPassDescriptor = {
      label: this.name,
      colorAttachments: [
        {
          view: albedoView,
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0.53, g: 0.81, b: 0.98, a: 1.0 },
        },
        {
          view: normalView,
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 },
        },
      ],
      depthStencilAttachment: {
        view: depthView,
        depthClearValue: 1.0,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
    };

    const pass = this.timestamp.beginRenderPass(
      encoder,
      renderPassDescriptor,
      this.name,
    );
    pass.setPipeline(this.pipeline);

    pass.setBindGroup(0, this.frameBindGroup);
    pass.setBindGroup(1, this.objectBindGroup);
    pass.setBindGroup(3, this.materialBindGroup);

    pass.setVertexBuffer(0, this.vertexBuffer);
    pass.setIndexBuffer(this.indexBuffer, "uint16");
    const indexCount = this.indexBuffer.size / Uint16Array.BYTES_PER_ELEMENT;
    pass.drawIndexed(indexCount);
    pass.end();

    this.lastDrawCallCount++;
    this.lastTriangleCount += indexCount / 3;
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
            arrayStride: FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT, // 6 floats per vertex (position + texcoord + normal + packed (AO + face))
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
              {
                shaderLocation: 2,
                offset: 5 * Float32Array.BYTES_PER_ELEMENT,
                format: "uint32", // packed (AO + face)
              },
            ],
          },
        ],
      },
      fragment: {
        module: shaderModule,
        entryPoint: "fs_main",
        targets: [
          { format: GPU_COLOR_FORMAT }, // @location(0) gbuffer_albedo
          { format: GPU_COLOR_FORMAT }, // @location(1) gbuffer_normal
        ],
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
