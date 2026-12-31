import { Logger } from "../../debug/Logger";
import {
  GPU_COLOR_FORMAT,
  GPU_DEPTH_FORMAT,
  TERRAIN_VERTEX_STRIDE_BYTES,
} from "../../gpu/gpuLimits";
import type { RenderPass } from "./RenderPass";
import geometryWGSLModule from "../shaders/geometry.wgsl?raw";
import type Timestamp from "../Timestamp";
import {
  GeometryGroup,
  RenderResource,
  TerrainAttribute,
  TerrainVertexLayout,
} from "../Constants";
import { FrameStats } from "../../debug/stats/FrameStats";
import type { Chunk } from "../../core/world/chunk/Chunk";
import type { Frustum } from "../Frustum";

export class GeometryPass implements RenderPass {
  readonly name = "GeometryPass";
  lastDrawCallCount = 0;
  lastTriangleCount = 0;
  private lastCulledCount = 0;

  private pipeline!: GPURenderPipeline;

  private frameBindGroup!: GPUBindGroup;
  private objectBindGroup!: GPUBindGroup;
  private materialBindGroup!: GPUBindGroup;

  private chunks: readonly Chunk[] = [];

  private frustum: Frustum | null = null;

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

  getLastCulledCount(): number {
    return this.lastCulledCount;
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

  setChunks(chunks: readonly Chunk[]): void {
    this.chunks = chunks;
  }

  setFrustum(frustum: Frustum): void {
    this.frustum = frustum;
  }

  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void {
    const albedoView = resources.get(RenderResource.GBUFFER_ALBEDO);
    const normalView = resources.get(RenderResource.GBUFFER_NORMAL);
    const depthView = resources.get(RenderResource.GBUFFER_DEPTH);

    if (!albedoView || !normalView || !depthView) {
      Logger.error(this.name + ": missing required resource views");
      return;
    }

    this.lastDrawCallCount = 0;
    this.lastTriangleCount = 0;
    this.lastCulledCount = 0;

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
          clearValue: { r: 0.0, g: 0.0, b: 0.0, a: 0.0 },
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

    pass.setBindGroup(GeometryGroup.FRAME, this.frameBindGroup);
    pass.setBindGroup(GeometryGroup.MATERIAL, this.materialBindGroup);
    pass.setBindGroup(GeometryGroup.OBJECT, this.objectBindGroup);

    const frustum = this.frustum;

    for (const chunk of this.chunks) {
      const gpu = chunk.gpuMesh;
      if (!gpu || gpu.indexBuffer.size === 0) continue;

      if (
        frustum &&
        !frustum.intersectsAABB(
          chunk.minX,
          chunk.minY,
          chunk.minZ,
          chunk.maxX,
          chunk.maxY,
          chunk.maxZ,
        )
      ) {
        this.lastCulledCount++;
        continue;
      }
      const indexCount = gpu.indexBuffer.size / Uint32Array.BYTES_PER_ELEMENT;

      pass.setVertexBuffer(0, gpu.vertexBuffer);
      pass.setIndexBuffer(gpu.indexBuffer, "uint32");
      pass.drawIndexed(indexCount);

      this.lastDrawCallCount++;
      this.lastTriangleCount += indexCount / 3;
    }

    pass.end();

    FrameStats.increment(FrameStats.KEY.CHUNK_DRAWS, this.lastDrawCallCount);
    FrameStats.increment(FrameStats.KEY.CULLED_CHUNKS, this.lastCulledCount);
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
            arrayStride: TERRAIN_VERTEX_STRIDE_BYTES,
            attributes: [
              {
                shaderLocation: TerrainAttribute.POSITION_LOCATION,
                offset: TerrainVertexLayout.POSITION_OFFSET_BYTES,
                format: "float32x3", // position
              },
              {
                shaderLocation: TerrainAttribute.TEXCOORD_LOCATION,
                offset: TerrainVertexLayout.TEXCOORD_OFFSET_BYTES,
                format: "float32x2", // texcoord
              },
              {
                shaderLocation: TerrainAttribute.PACKED_NL_LOCATION,
                offset: TerrainVertexLayout.PACKED_NL_OFFSET_BYTES,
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
        cullMode: "back",
      },
    });
  }
}
