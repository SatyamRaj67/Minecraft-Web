import { Logger } from "../../debug/Logger";
import type { RenderPass } from "./RenderPass";
import wireframeWGSLModule from "../shaders/wireframe.wgsl?raw";
import type Timestamp from "../Timestamp";
import {
  FLOATS_PER_VERTEX,
  GPU_DEPTH_FORMAT,
  TERRAIN_VERTEX_STRIDE_BYTES,
} from "../../gpu/gpuLimits";
import {
  RenderResource,
  TerrainAttribute,
  TerrainVertexLayout,
  WireframeGroup,
} from "../Constants";
import type { Chunk } from "../../core/world/chunk/Chunk";
import { FRUSTUM_EDGE_INDICES, type Frustum } from "../Frustum";

export class WireframePass implements RenderPass {
  readonly name = "WireframePass";
  lastDrawCallCount = 0;

  private device!: GPUDevice;
  private timestamp!: Timestamp;
  private pipeline!: GPURenderPipeline;

  private frameBindGroup!: GPUBindGroup;
  private objectBindGroup!: GPUBindGroup;

  private frustum: Frustum | null = null;

  private frustumVB!: GPUBuffer;
  private frustumIB!: GPUBuffer;
  private readonly frustumVertexData = new Float32Array(8 * FLOATS_PER_VERTEX);
  private showFrozenFrustum: boolean = false;

  private chunks: readonly Chunk[] = [];

  onInit(
    device: GPUDevice,
    format: GPUTextureFormat,
    timestamp: Timestamp,
  ): void {
    this.device = device;
    this.timestamp = timestamp;
    this.pipeline = this.buildPipeline(device, format);

    this.frustumVB = this.device.createBuffer({
      label: "Frozen Frustum VB",
      size: this.frustumVertexData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.frustumIB = this.device.createBuffer({
      label: "Frozen Frustum IB",
      size: FRUSTUM_EDGE_INDICES.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.frustumIB, 0, FRUSTUM_EDGE_INDICES);

    Logger.info(this.name + " initialized");
  }

  getPipeline(): GPURenderPipeline {
    return this.pipeline;
  }

  onResize(_w: number, _h: number): void {}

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

  setFrustum(frustum: Frustum): void {
    this.frustum = frustum;
  }

  setFrozenFrustum(corners: Float32Array | null): void {
    this.showFrozenFrustum = corners !== null;
    if (!corners) return;

    for (let i = 0; i < 8; i++) {
      const base = i * FLOATS_PER_VERTEX;
      this.frustumVertexData[base + 0] = corners[i * 3 + 0]!;
      this.frustumVertexData[base + 1] = corners[i * 3 + 1]!;
      this.frustumVertexData[base + 2] = corners[i * 3 + 2]!;
    }
    this.device.queue.writeBuffer(this.frustumVB, 0, this.frustumVertexData);
  }

  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void {
    const wireframeView = resources.get(RenderResource.GBUFFER_WIREFRAME);
    const depthView = resources.get(RenderResource.GBUFFER_DEPTH);

    if (!wireframeView || !depthView) {
      Logger.error(this.name + ": missing required resource views");
      return;
    }

    this.lastDrawCallCount = 0;

    const renderPassDescriptor: GPURenderPassDescriptor = {
      label: `${this.name}`,
      colorAttachments: [
        {
          view: wireframeView,
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 },
        },
      ],
      depthStencilAttachment: {
        view: depthView,
        depthReadOnly: true,
      },
    };
    const pass = this.timestamp.beginRenderPass(
      encoder,
      renderPassDescriptor,
      this.name,
    );
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(WireframeGroup.FRAME, this.frameBindGroup);
    pass.setBindGroup(WireframeGroup.OBJECT, this.objectBindGroup);

    const frustum = this.frustum;

    for (const chunk of this.chunks) {
      const gpuMesh = chunk.gpuMesh;
      if (!gpuMesh || gpuMesh.indexBuffer.size === 0) continue;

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
        continue;
      }

      pass.setVertexBuffer(0, gpuMesh.vertexBuffer);
      pass.setIndexBuffer(gpuMesh.wireframeIndexBuffer, "uint32");
      pass.drawIndexed(
        gpuMesh.wireframeIndexBuffer.size / Uint32Array.BYTES_PER_ELEMENT,
      );

      this.lastDrawCallCount++;
    }

    // === Draw Frozen Frustum ===
    if (this.showFrozenFrustum) {
      pass.setVertexBuffer(0, this.frustumVB);
      pass.setIndexBuffer(this.frustumIB, "uint32");
      pass.drawIndexed(FRUSTUM_EDGE_INDICES.length);
      this.lastDrawCallCount++;
    }

    pass.end();
  }

  onDestroy(): void {
    this.frustumVB.destroy();
    this.frustumIB.destroy();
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
        targets: [{ format }],
      },
      depthStencil: {
        format: GPU_DEPTH_FORMAT,
        depthWriteEnabled: false,
        depthCompare: "less-equal",
      },
      primitive: {
        topology: "line-list",
      },
    });
  }
}
