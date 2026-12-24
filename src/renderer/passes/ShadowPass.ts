import { mat4, vec3, type Mat4, type Vec3 } from "wgpu-matrix";
import type Timestamp from "../Timestamp";
import type { RenderPass } from "./RenderPass";
import ShadowWGSLModule from "../shaders/shadow.wgsl?raw";
import { createUniformBuffer, GpuBuffer } from "../../gpu/gpuBuffer";
import { Logger } from "../../debug/Logger";
import { RenderResource } from "../Constants";
import { FrameStats } from "../../debug/stats/FrameStats";
import { FLOATS_PER_VERTEX, GPU_SHADOW_FORMAT } from "../../gpu/gpuLimits";
import type { Chunk } from "../../core/world/chunk/Chunk";
import type { Frustum } from "../Frustum";

export const SHADOW_MAP_SIZE = 2048;

export class ShadowPass implements RenderPass {
  readonly name = "ShadowPass";
  lastDrawCallCount = 0;
  lastTriangleCount = 0;

  private device!: GPUDevice;
  private timestamp!: Timestamp;
  private pipeline!: GPURenderPipeline;

  private lightUniformBuffer!: GpuBuffer;
  private lightBindGroup!: GPUBindGroup;
  private objectBindGroup!: GPUBindGroup;

  private frustum: Frustum | null = null;

  private chunks: readonly Chunk[] = [];

  private lightViewProj: Mat4 = mat4.identity();

  onInit(
    device: GPUDevice,
    _format: GPUTextureFormat,
    timestamp: Timestamp,
  ): void {
    this.device = device;
    this.timestamp = timestamp;
    this.pipeline = this.buildPipeline(device);

    this.lightUniformBuffer = createUniformBuffer(
      device,
      16 * Float32Array.BYTES_PER_ELEMENT,
      `${this.name} LightViewProj Buffer`,
    );

    this.lightBindGroup = device.createBindGroup({
      label: `${this.name} Light Bind Group`,
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        {
          binding: 0,
          resource: { buffer: this.lightUniformBuffer.buffer },
        },
      ],
    });

    Logger.info(`${this.name} initialized`);
  }

  getPipeline(): GPURenderPipeline {
    return this.pipeline;
  }

  onResize(_w: number, _h: number): void {}

  setObjectBindGroup(objectBindGroup: GPUBindGroup): void {
    this.objectBindGroup = objectBindGroup;
  }

  setChunks(chunks: readonly Chunk[]): void {
    this.chunks = chunks;
  }

  setFrustum(frustum: Frustum): void {
    this.frustum = frustum;
  }

  //   ! AI MADE FUNCTION
  updateLightMatrix(
    focusPos: Vec3 | readonly [number, number, number],
    sunDir: readonly [number, number, number],
    halfExtent = 64,
    depthHalfExtent = 128,
  ): Mat4 {
    const dir = vec3.normalize(sunDir);
    const up: [number, number, number] =
      Math.abs(dir[1]!) > 0.99 ? [0, 0, 1] : [0, 1, 0];

    // Pure rotation into light space to snap focusPos to shadow texel boundaries
    const rotView = mat4.lookAt([0, 0, 0], vec3.negate(dir), up);
    const centerLS = vec3.transformMat4(focusPos, rotView);

    // Snap the center to the nearest texel
    const texelWorldSize = (halfExtent * 2) / SHADOW_MAP_SIZE;
    centerLS[0] = Math.floor(centerLS[0]! / texelWorldSize) * texelWorldSize;
    centerLS[1] = Math.floor(centerLS[1]! / texelWorldSize) * texelWorldSize;

    // Transpose == inverse for an orthonormal rotation matrix
    const snappedCenter = vec3.transformMat4(centerLS, mat4.transpose(rotView));
    const eye = vec3.addScaled(snappedCenter, dir, depthHalfExtent);

    const lightView = mat4.lookAt(eye, snappedCenter, up);
    // wgpu-matrix ortho natively targets WebGPU [0, 1] depth range
    const lightProj = mat4.ortho(
      -halfExtent,
      halfExtent,
      -halfExtent,
      halfExtent,
      0.1,
      depthHalfExtent * 2,
    );

    this.lightViewProj = mat4.multiply(lightProj, lightView);
    this.lightUniformBuffer.write(
      this.device,
      new Float32Array(this.lightViewProj),
    );

    return this.lightViewProj;
  }

  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void {
    const shadowMapView = resources.get(RenderResource.SHADOW_MAP);

    if (!shadowMapView) {
      Logger.error(`${this.name} missing required resource views`);
      return;
    }

    this.lastDrawCallCount = 0;
    this.lastTriangleCount = 0;

    const descriptor: GPURenderPassDescriptor = {
      label: `${this.name} Render Pass`,
      colorAttachments: [],
      depthStencilAttachment: {
        view: shadowMapView,
        depthLoadOp: "clear",
        depthStoreOp: "store",
        depthClearValue: 1.0,
      },
    };

    const pass = this.timestamp.beginRenderPass(encoder, descriptor, this.name);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.lightBindGroup);
    pass.setBindGroup(1, this.objectBindGroup);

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
      pass.setIndexBuffer(gpuMesh.indexBuffer, "uint32");
      const indexCount =
        gpuMesh.indexBuffer.size / Uint32Array.BYTES_PER_ELEMENT;
      pass.drawIndexed(indexCount);
      this.lastDrawCallCount++;
    }

    pass.end();

    FrameStats.increment(FrameStats.KEY.SHADOW_DRAWS, this.lastDrawCallCount);
  }

  onDestroy(): void {
    this.lightUniformBuffer.destroy();
  }

  private buildPipeline(device: GPUDevice): GPURenderPipeline {
    const shaderModule = device.createShaderModule({
      label: `${this.name} Shader Module`,
      code: ShadowWGSLModule,
    });

    return device.createRenderPipeline({
      label: `${this.name} Pipeline`,
      layout: "auto",
      vertex: {
        module: shaderModule,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT,
            attributes: [
              {
                shaderLocation: 0,
                offset: 0,
                format: "float32x3", // position
              },
            ],
          },
        ],
      },
      depthStencil: {
        format: GPU_SHADOW_FORMAT,
        depthWriteEnabled: true,
        depthCompare: "less",
        depthBias: 2,
        depthBiasSlopeScale: 2.0,
      },
      primitive: {
        topology: "triangle-list",
        cullMode: "back",
      },
    });
  }
}
