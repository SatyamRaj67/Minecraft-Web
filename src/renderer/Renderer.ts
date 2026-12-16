import { FrameStats } from "../debug/stats/FrameStats";
import { Logger } from "../debug/Logger";
import { Player } from "../core/player/Player";
import commonModuleWGSL from "./shaders/common.wgsl?raw";
import { mat4 } from "wgpu-matrix";
import Timestamp from "./Timestamp";
import { Textures } from "./Textures";
import type { MeshData } from "../core/world/Mesher";
import { GPU_DEPTH_FORMAT } from "../gpu/gpuLimits";
import type { Aside } from "../debug/Aside";

export class Renderer {
  private width: number = 1;
  private height: number = 1;

  private pipeline!: GPURenderPipeline;
  private globalsBuffer!: GPUBuffer;
  private globalsBindGroup!: GPUBindGroup;
  private depthTexture!: GPUTexture;
  private textureBindGroup!: GPUBindGroup;
  private texture!: GPUTexture;
  private debugBuffers = new Map<number, GPUBuffer>();
  private debugBindGroups = new Map<number, GPUBindGroup>();
  private previewDepthTexture!: GPUTexture;

  private vertexBuffer!: GPUBuffer;
  private indexBuffer!: GPUBuffer;
  private indexCount = 0;

  private timestamp!: Timestamp;

  constructor(
    private device: GPUDevice,
    private context: GPUCanvasContext,
    private format: GPUTextureFormat,
    private player: Player,
    private aside: Aside,
  ) {
    this.player = player;
    this.textures = new Textures(device);
    this.aside = aside;
  }

  private textures: Textures;

  async init(width: number, height: number): Promise<void> {
    const module = this.device.createShaderModule({
      label: "Common Module",
      code: commonModuleWGSL,
    });

    // === Pipeline ===
    this.pipeline = this.device.createRenderPipeline({
      label: "Triangle Pipeline",
      layout: "auto",
      vertex: {
        module,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: 5 * Float32Array.BYTES_PER_ELEMENT,
            attributes: [
              {
                shaderLocation: 0,
                offset: 0,
                format: "float32x3",
              },
              {
                shaderLocation: 1,
                offset: 3 * Float32Array.BYTES_PER_ELEMENT,
                format: "float32x2",
              },
            ],
          },
        ],
      },
      fragment: {
        module,
        entryPoint: "fs_main",
        targets: [{ format: this.format }],
      },
      primitive: {
        topology: "triangle-list",
        // cullMode: "back",
      },
      depthStencil: {
        format: GPU_DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: "less",
      },
    });

    // === Buffers ===
    this.globalsBuffer = this.device.createBuffer({
      label: "Global MVP Uniforms",
      size: 3 * 16 * Float32Array.BYTES_PER_ELEMENT,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.texture = await this.textures.createTexture(
      `${import.meta.env.BASE_URL}assets/deepslate.png`,
    );

    // === Bind Groups ===
    this.globalsBindGroup = this.device.createBindGroup({
      label: "Global MVP Bind Group",
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.globalsBuffer } }],
    });
    this.depthTexture = this.device.createTexture({
      label: "Depth Texture",
      size: [width, height],
      format: GPU_DEPTH_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.textureBindGroup = this.device.createBindGroup({
      label: "Texture Bind Group",
      layout: this.pipeline.getBindGroupLayout(3),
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

    // === Debug ===
    const debugLayout = this.pipeline.getBindGroupLayout(1);

    for (const mode of this.aside.allModes) {
      //       struct DebugUniforms {
      //     mode: u32,
      //     near: f32,
      //     far: f32,
      //     _pad: f32,
      // }
      const data = new ArrayBuffer(4 * 4);
      new Uint32Array(data, 0, 1)[0] = mode; // mode
      new Float32Array(data, 4, 2)[0] = 0.1; // near
      new Float32Array(data, 8, 1)[0] = 100; // far
      new Float32Array(data, 12, 1)[0] = 0; // _pad

      const buffer = this.device.createBuffer({
        label: `DebugUniform_${mode}`,
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(buffer, 0, data);

      const bindGroup = this.device.createBindGroup({
        label: `DebugBindGroup_${mode}`,
        layout: debugLayout,
        entries: [{ binding: 0, resource: { buffer } }],
      });

      this.debugBuffers.set(mode, buffer);
      this.debugBindGroups.set(mode, bindGroup);
    }

    this.previewDepthTexture = this.device.createTexture({
      label: "Preview Depth Texture",
      size: [this.aside.PREVIEW_W, this.aside.PREVIEW_H],
      format: GPU_DEPTH_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });

    // === Timestamp ===
    this.timestamp = new Timestamp(this.device);

    this.resize(width, height);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.updateDepthTexture(width, height);
  }

  update(): void {
    const modelMatrix = mat4.translation([0, 0, 0]);

    const viewMatrix = this.player.getCameraMatrix();
    const projectionMatrix = mat4.perspective(
      (90 * Math.PI) / 180,
      this.width / this.height,
      0.1,
      100,
    );

    const globals = new Float32Array(3 * 16);
    globals.set(modelMatrix, 0);
    globals.set(viewMatrix, 16);
    globals.set(projectionMatrix, 32);
    this.device.queue.writeBuffer(this.globalsBuffer, 0, globals);

    const encoder = this.device.createCommandEncoder({
      label: `Frame_${FrameStats.frameNumber}`,
    });

    const colorTexture = this.context.getCurrentTexture();
    const depthTexture = this.updateDepthTexture(
      colorTexture.width,
      colorTexture.height,
    );

    const renderPassDescriptor: GPURenderPassDescriptor = {
      label: "Main RenderPass",
      colorAttachments: [
        {
          view: colorTexture.createView(),
          loadOp: "clear",
          storeOp: "store",
        },
      ],
      depthStencilAttachment: {
        view: depthTexture.createView(),
        depthClearValue: 1.0,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
    };

    const pass = this.timestamp.beginRenderPass(encoder, renderPassDescriptor);
    this.drawMesh(pass, this.aside.activeMode);
    pass.end();

    if (this.aside.isActive) {
      for (const slot of this.aside.previewSlots) {
        const previewPass = encoder.beginRenderPass({
          label: `Preview RenderPass (Mode ${slot.mode})`,
          colorAttachments: [
            {
              view: slot.ctx.getCurrentTexture().createView(),
              loadOp: "clear",
              storeOp: "store",
            },
          ],
          depthStencilAttachment: {
            view: this.previewDepthTexture.createView(),
            depthClearValue: 1.0,
            depthLoadOp: "clear",
            depthStoreOp: "store",
          },
        });
        this.drawMesh(previewPass, slot.mode);
        previewPass.end();
      }
    }

    const commandBuffer = encoder.finish();
    this.device.queue.submit([commandBuffer]);

    this.timestamp
      .getResult()
      .then((gpuTime) => {
        FrameStats.set(FrameStats.KEY.GPU_FRAME_NS, gpuTime);
      })
      .catch((error: unknown) => {
        Logger.warn("Renderer: GPU timestamp readback failed", { error });
      });
  }

  updateDepthTexture(width: number, height: number): GPUTexture {
    if (
      !this.depthTexture ||
      this.depthTexture.width !== width ||
      this.depthTexture.height !== height
    ) {
      this.depthTexture.destroy();
      this.depthTexture = this.device.createTexture({
        label: "Depth Texture",
        size: [width, height],
        format: GPU_DEPTH_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
    }

    return this.depthTexture;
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

    this.indexCount = meshData.indexCount;
  }

  drawMesh(pass: GPURenderPassEncoder, mode: number): void {
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.globalsBindGroup);
    pass.setBindGroup(1, this.debugBindGroups.get(mode)!);
    pass.setBindGroup(3, this.textureBindGroup);
    pass.setVertexBuffer(0, this.vertexBuffer);
    pass.setIndexBuffer(this.indexBuffer, "uint16");
    pass.drawIndexed(this.indexCount);
  }

  destroy(): void {
    this.vertexBuffer.destroy();
    this.indexBuffer.destroy();
    this.globalsBuffer.destroy();
    this.texture.destroy();
    this.depthTexture.destroy();
    this.previewDepthTexture.destroy();
    for (const buffer of this.debugBuffers.values()) buffer.destroy();
    Logger.info("Renderer: destroyed");
  }
}
