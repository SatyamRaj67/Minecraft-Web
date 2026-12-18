import { RenderGraph } from "./graph/RenderGraph";
import { FrameStats } from "../debug/stats/FrameStats";
import { Logger } from "../debug/Logger";
import { Player } from "../core/player/Player";
import { mat4 } from "wgpu-matrix";
import Timestamp from "./Timestamp";
import { Textures } from "./Textures";
import type { MeshData } from "../core/world/Mesher";
import { GPU_COLOR_FORMAT, GPU_DEPTH_FORMAT } from "../gpu/gpuLimits";
import type { Aside } from "../debug/Aside";

import { GeometryPass } from "./passes/GeometryPass";
import { WireframePass } from "./passes/WireframePass";
import { DebugPass } from "./passes/DebugPass";

import { createUniformBuffer, type GpuBuffer } from "../gpu/gpuBuffer";

export class Renderer {
  private graph: RenderGraph;
  private width: number = 1;
  private height: number = 1;

  private geometryPass: GeometryPass;
  private wireframePass: WireframePass;
  private debugPass: DebugPass;

  private frameUniformBuffer!: GpuBuffer;
  private objectUniformBuffer!: GpuBuffer;

  private textureBindGroup!: GPUBindGroup;
  private texture!: GPUTexture;

  private vertexBuffer!: GPUBuffer;
  private indexBuffer!: GPUBuffer;
  private wireframeIndexBuffer!: GPUBuffer;

  private timestamp!: Timestamp;
  private textures: Textures;

  constructor(
    private device: GPUDevice,
    private context: GPUCanvasContext,
    private format: GPUTextureFormat,
    private player: Player,
    private aside: Aside,
  ) {
    this.graph = new RenderGraph(device, 1, 1);
    this.player = player;
    this.textures = new Textures(device);
    this.aside = aside;

    this.geometryPass = new GeometryPass();
    this.wireframePass = new WireframePass();
    this.debugPass = new DebugPass();
  }

  async init(width: number, height: number): Promise<void> {
    this.width = width;
    this.height = height;

    // === Timestamp ===
    this.timestamp = new Timestamp(this.device);

    this.geometryPass.onInit(this.device, this.format, this.timestamp);
    this.wireframePass.onInit(this.device, GPU_COLOR_FORMAT, this.timestamp);
    this.debugPass.onInit(this.device, this.format, this.timestamp);

    // === Global Buffers ===
    this.frameUniformBuffer = createUniformBuffer(
      this.device,
      2 * 16 * Float32Array.BYTES_PER_ELEMENT,
      "Frame Uniform Buffer",
    );
    this.objectUniformBuffer = createUniformBuffer(
      this.device,
      16 * Float32Array.BYTES_PER_ELEMENT,
      "Object Uniform Buffer",
    );

    this.texture = await this.textures.createTexture(
      `${import.meta.env.BASE_URL}assets/deepslate.png`,
    );

    // === Geometry Pass Bind Groups ===
    this.buildBindGroupLayouts();

    this.wireframePass.onResize(width, height);
    this.graph.updateSwapchainSize(width, height);
    Logger.info(`Renderer: initialized ${width}x${height}`);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.wireframePass.onResize(width, height);
    this.graph.updateSwapchainSize(width, height);

    Logger.verbose("Renderer", `Resized to ${width}x${height}`);
  }

  update(): void {
    this.buildFrameBuffer();
    this.buildObjectBuffer();

    this.graph.reset();

    const outputs: Array<{ handle: string; mode: number }> = [
      { handle: "swapchain", mode: this.aside.activeMode },
    ];

    const previewViews = new Map<string, GPUTextureView>();

    if (this.aside.isActive) {
      this.aside.previewSlots.forEach((slot, index) => {
        const handle = `Debug Preview: ${index}`;

        outputs.push({ handle, mode: slot.mode });
        previewViews.set(handle, slot.ctx.getCurrentTexture().createView());

        this.graph.declareResource({
          handle,
          format: this.format,
          width: this.aside.PREVIEW_W,
          height: this.aside.PREVIEW_H,
        });
      });
    }

    this.debugPass.setOutputs(outputs);

    this.graph.declareResource({
      handle: "swapchain",
      format: this.format,
    });
    this.graph.declareResource({
      handle: "gbuffer_albedo",
      format: GPU_COLOR_FORMAT,
    });
    this.graph.declareResource({
      handle: "gbuffer_normal",
      format: GPU_COLOR_FORMAT,
    });
    this.graph.declareResource({
      handle: "gbuffer_depth",
      format: GPU_DEPTH_FORMAT,
    });
    this.graph.declareResource({
      handle: "gbuffer_wireframe",
      format: GPU_COLOR_FORMAT,
    });

    this.graph.addPass({
      name: "GeometryPass",
      pass: this.geometryPass,
      reads: [],
      writes: ["gbuffer_albedo", "gbuffer_normal", "gbuffer_depth"],
    });

    const needsWireframePass = outputs.some((output) => output.mode === 2);

    if (needsWireframePass) {
      this.graph.addPass({
        name: "WireframePass",
        pass: this.wireframePass,
        reads: ["gbuffer_depth"],
        writes: ["gbuffer_wireframe"],
      });
    }

    this.graph.addPass({
      name: "DebugPass",
      pass: this.debugPass,
      reads: [
        "gbuffer_albedo",
        "gbuffer_normal",
        "gbuffer_depth",
        "gbuffer_wireframe",
      ],
      writes: outputs.map((o) => o.handle),
    });

    this.graph.compile();

    const encoder = this.device.createCommandEncoder({
      label: `Frame_${FrameStats.frameNumber}`,
    });
    const swapTexture = this.context.getCurrentTexture();
    const swapView = swapTexture.createView();

    this.timestamp.beginFrame();
    this.graph.execute(encoder, swapView, previewViews);
    const timestampReadback = this.timestamp.endFrame(encoder);
    this.device.queue.submit([encoder.finish()]);

    if (timestampReadback) {
      void this.timestamp
        .readResults(timestampReadback)
        .then((timings) => {
          let measuredPassTotalNs = 0;

          for (const timing of timings) {
            measuredPassTotalNs += timing.durationNs;
            FrameStats.set(`gpuPass.${timing.name}Ns`, timing.durationNs);
          }

          FrameStats.set(FrameStats.KEY.GPU_FRAME_NS, measuredPassTotalNs);
        })
        .catch((error: unknown) => {
          Logger.warn("Renderer: GPU timestamp readback failed", { error });
        });
    }

    FrameStats.setGauge(FrameStats.KEY.VRAM_BYTES, this.estimateVRAMUsage());
  }

  setMesh(meshData: MeshData): void {
    this.vertexBuffer = this.device.createBuffer({
      label: "Vertex Buffer",
      size: meshData.vertices.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.vertexBuffer, 0, meshData.vertices);

    this.indexBuffer = this.device.createBuffer({
      label: "Index Buffer",
      size: meshData.indices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.indexBuffer, 0, meshData.indices);

    this.wireframeIndexBuffer = this.device.createBuffer({
      label: "Wireframe Index Buffer",
      size: meshData.wireframeIndices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(
      this.wireframeIndexBuffer,
      0,
      meshData.wireframeIndices,
    );

    this.geometryPass.setMesh(this.vertexBuffer, this.indexBuffer);
    this.wireframePass.setMesh(this.vertexBuffer, this.wireframeIndexBuffer);
  }

  destroy(): void {
    this.vertexBuffer.destroy();
    this.indexBuffer.destroy();
    this.graph.destroy();
    this.texture.destroy();
    this.timestamp.destroy();

    this.geometryPass.onDestroy();
    this.wireframePass.onDestroy();
    this.debugPass.onDestroy();

    this.frameUniformBuffer.destroy();
    this.objectUniformBuffer.destroy();
    this.wireframeIndexBuffer.destroy();
    Logger.info("Renderer: destroyed");
  }

  // === Private Helper ===
  private buildBindGroupLayouts(): void {
    const geometryPipeline = this.geometryPass.getPipeline();

    const frameBindGroup = this.device.createBindGroup({
      label: "Frame Bind Group",
      layout: geometryPipeline.getBindGroupLayout(0),
      entries: [
        {
          binding: 0,
          resource: { buffer: this.frameUniformBuffer.buffer },
        },
      ],
    });

    const objectBindGroup = this.device.createBindGroup({
      label: "Object Bind Group",
      layout: geometryPipeline.getBindGroupLayout(1),
      entries: [
        {
          binding: 0,
          resource: {
            buffer: this.objectUniformBuffer.buffer,
          },
        },
      ],
    });

    this.textureBindGroup = this.device.createBindGroup({
      label: "Texture Bind Group",
      layout: geometryPipeline.getBindGroupLayout(3),
      entries: [
        {
          binding: 0,
          resource: this.device.createSampler({
            magFilter: "nearest",
            minFilter: "nearest",
          }),
        },
        { binding: 1, resource: this.texture.createView() },
      ],
    });

    const wireframePipeline = this.wireframePass.getPipeline();
    const wireframeFrameBindGroup = this.device.createBindGroup({
      label: "Wireframe Frame Bind Group",
      layout: wireframePipeline.getBindGroupLayout(0),
      entries: [
        {
          binding: 0,
          resource: { buffer: this.frameUniformBuffer.buffer },
        },
      ],
    });
    const wireframeObjectBindGroup = this.device.createBindGroup({
      label: "Wireframe Object Bind Group",
      layout: wireframePipeline.getBindGroupLayout(1),
      entries: [
        {
          binding: 0,
          resource: { buffer: this.objectUniformBuffer.buffer },
        },
      ],
    });

    this.geometryPass.setBindGroups(
      frameBindGroup,
      objectBindGroup,
      this.textureBindGroup,
    );
    this.wireframePass.setBindGroups(
      wireframeFrameBindGroup,
      wireframeObjectBindGroup,
    );

    Logger.verbose("Renderer", "Bind groups created for GeometryPass");
  }

  private buildFrameBuffer(): void {
    const viewMatrix = this.player.getCameraMatrix();
    const projectionMatrix = mat4.perspective(
      (90 * Math.PI) / 180,
      this.width / this.height,
      0.1,
      1000,
    );

    const frameData = new Float32Array(32);
    frameData.set(viewMatrix, 0);
    frameData.set(projectionMatrix, 16);
    this.frameUniformBuffer.write(this.device, frameData);
  }

  private buildObjectBuffer(): void {
    const modelMatrix = mat4.identity();

    const objectData = new Float32Array(16);
    objectData.set(modelMatrix, 0);
    this.objectUniformBuffer.write(this.device, objectData);
  }

  private estimateVRAMUsage(): number {
    let total = 0;
    if (this.vertexBuffer) total += this.vertexBuffer.size;
    if (this.indexBuffer) total += this.indexBuffer.size;
    if (this.frameUniformBuffer) total += this.frameUniformBuffer.byteSize;
    if (this.objectUniformBuffer) total += this.objectUniformBuffer.byteSize;
    if (this.texture) total += this.texture.width * this.texture.height * 4;
    return total;
  }
}
