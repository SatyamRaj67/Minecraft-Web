import { Logger } from "../../debug/Logger";
import type { RenderPass } from "./RenderPass";
import wireframeWGSLModule from "../shaders/wireframe.wgsl?raw";
import type Timestamp from "../Timestamp";
import { TERRAIN_VERTEX_STRIDE_BYTES } from "../../gpu/gpuLimits";
import {
  RenderResource,
  TerrainAttribute,
  TerrainVertexLayout,
  WIRE_FRAME_SAMPLE_COUNT,
  WireframeDepthBinding,
  WireframeGroup,
} from "../Constants";
import type { Chunk } from "../../core/world/chunk/Chunk";

export class WireframePass implements RenderPass {
  readonly name = "WireframePass";
  lastDrawCallCount = 0;

  private device!: GPUDevice;
  private format!: GPUTextureFormat;
  private timestamp!: Timestamp;
  private pipeline!: GPURenderPipeline;

  private frameBindGroup!: GPUBindGroup;
  private objectBindGroup!: GPUBindGroup;

  private cachedDepthView: GPUTextureView | null = null;
  private depthBindGroup: GPUBindGroup | null = null;

  private msaaTexture: GPUTexture | null = null;
  private msaaView: GPUTextureView | null = null;

  private chunks: readonly Chunk[] = [];

  onInit(
    device: GPUDevice,
    format: GPUTextureFormat,
    timestamp: Timestamp,
  ): void {
    this.device = device;
    this.format = format;
    this.timestamp = timestamp;
    this.pipeline = this.buildPipeline(device, format);

    Logger.info(this.name + " initialized");
  }

  getPipeline(): GPURenderPipeline {
    return this.pipeline;
  }

  onResize(w: number, h: number): void {
    this.msaaTexture?.destroy();
    this.msaaTexture = this.device.createTexture({
      label: `${this.name} MSAA Color`,
      size: { width: w, height: h },
      sampleCount: WIRE_FRAME_SAMPLE_COUNT,
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.msaaView = this.msaaTexture.createView();

    this.cachedDepthView = null;
    this.depthBindGroup = null;
  }

  setChunks(chunks: readonly Chunk[]): void {
    this.chunks = chunks;
  }

  setBindGroups(
    frameBindGroup: GPUBindGroup,
    objectBindGroup: GPUBindGroup,
  ): void {
    this.frameBindGroup = frameBindGroup;
    this.objectBindGroup = objectBindGroup;
  }

  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void {
    const wireframeView = resources.get(RenderResource.GBUFFER_WIREFRAME);
    const depthView = resources.get(RenderResource.GBUFFER_DEPTH);

    if (!wireframeView || !depthView || !this.msaaView) {
      Logger.error(this.name + ": missing required resource views");
      return;
    }

    this.lastDrawCallCount = 0;

    if (depthView !== this.cachedDepthView) {
      this.cachedDepthView = depthView;
      this.depthBindGroup = this.device.createBindGroup({
        label: `${this.name} Depth Bind Group`,
        layout: this.pipeline.getBindGroupLayout(WireframeGroup.DEPTH),
        entries: [
          { binding: WireframeDepthBinding.TEXTURE, resource: depthView },
        ],
      });
    }

    const renderPassDescriptor: GPURenderPassDescriptor = {
      label: `${this.name}`,
      colorAttachments: [
        {
          view: this.msaaView,
          resolveTarget: wireframeView,
          loadOp: "clear",
          storeOp: "discard",
          clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 },
        },
      ],
    };
    const pass = this.timestamp.beginRenderPass(
      encoder,
      renderPassDescriptor,
      this.name,
    );
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(WireframeGroup.FRAME, this.frameBindGroup);
    pass.setBindGroup(WireframeGroup.OBJECT, this.objectBindGroup);
    pass.setBindGroup(WireframeGroup.DEPTH, this.depthBindGroup);

    for (const chunk of this.chunks) {
      const gpuMesh = chunk.gpuMesh;
      if (!gpuMesh || gpuMesh.indexBuffer.size === 0) continue;

      pass.setVertexBuffer(0, gpuMesh.vertexBuffer);
      pass.setIndexBuffer(gpuMesh.wireframeIndexBuffer, "uint32");
      pass.drawIndexed(
        gpuMesh.wireframeIndexBuffer.size / Uint32Array.BYTES_PER_ELEMENT,
      );

      this.lastDrawCallCount++;
    }

    pass.end();
  }

  onDestroy(): void {
    this.msaaTexture?.destroy();
    this.msaaTexture = null;
    this.msaaView = null;
  }

  //   === Private Helper ===
  private buildPipeline(
    device: GPUDevice,
    format: GPUTextureFormat,
  ): GPURenderPipeline {
    const shaderModule = device.createShaderModule({
      label: `${this.name} Shader Module`,
      code: wireframeWGSLModule,
    });

    return device.createRenderPipeline({
      label: `${this.name} Pipeline`,
      layout: "auto",
      vertex: {
        module: shaderModule,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: TERRAIN_VERTEX_STRIDE_BYTES,
            attributes: [
              {
                shaderLocation: TerrainAttribute.POSITION_LOCATION,
                offset: TerrainVertexLayout.POSITION_OFFSET_BYTES,
                format: "float32x3", // position
              },
            ],
          },
        ],
      },
      fragment: {
        module: shaderModule,
        entryPoint: "fs_main",
        targets: [
          {
            format: format,
            blend: {
              color: { operation: "max", srcFactor: "one", dstFactor: "one" },
              alpha: { operation: "max", srcFactor: "one", dstFactor: "one" },
            },
          },
        ],
      },
      primitive: {
        topology: "line-list",
      },
      multisample: {
        count: WIRE_FRAME_SAMPLE_COUNT,
      },
    });
  }
}
