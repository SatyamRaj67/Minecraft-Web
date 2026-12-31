import type Timestamp from "../Timestamp";
import type { RenderPass } from "./RenderPass";
import SelectionWGSLModule from "../shaders/selection.wgsl?raw";
import { GPU_DEPTH_FORMAT } from "../../gpu/gpuLimits";
import { createUniformBuffer, GpuBuffer } from "../../gpu/gpuBuffer";
import { RenderResource } from "../Constants";
import { Logger } from "../../debug/Logger";
import { FrameStats } from "../../debug/stats/FrameStats";

// Basically, These just define like the lines, but like, they should be a big bigger than the actual block so to avoid clipping and all..
const EPS = 0.002;
const LO = -EPS;
const HI = 1 + EPS;

const CUBE_VERTICES = new Float32Array([
  // 1
  LO,
  LO,
  LO,
  // 2
  HI,
  LO,
  LO,
  // 3
  HI,
  LO,
  HI,
  // 4
  LO,
  LO,
  HI,
  // 5
  LO,
  HI,
  LO,
  // 6
  HI,
  HI,
  LO,
  // 7
  HI,
  HI,
  HI,
  // 8
  LO,
  HI,
  HI,
]);

const CUBE_INDICES = new Uint16Array([
  // bottom face
  0, 1, 1, 2, 2, 3, 3, 0,
  // top face
  4, 5, 5, 6, 6, 7, 7, 4,
  // vertical edges
  0, 4, 1, 5, 2, 6, 3, 7,
]);

export class SelectionPass implements RenderPass {
  readonly name = "SelectionPass";
  lastDrawCallCount = 0;

  private device!: GPUDevice;
  private timestamp!: Timestamp;
  private pipeline!: GPURenderPipeline;

  private frameBindGroup!: GPUBindGroup;
  private selectionBuffer!: GpuBuffer;
  private selectionBindGroup!: GPUBindGroup;

  private vertexBuffer!: GPUBuffer;
  private indexBuffer!: GPUBuffer;

  private readonly uniformData = new Float32Array(8); // blockPos(3)+pad(1) + color(4)
  private hasTarget = false;

  onInit(
    device: GPUDevice,
    format: GPUTextureFormat,
    timestamp: Timestamp,
  ): void {
    this.device = device;
    this.timestamp = timestamp;
    this.pipeline = this.buildPipeline(device, format);

    this.selectionBuffer = createUniformBuffer(
      device,
      this.uniformData.byteLength,
      "SelectionPass UB",
    );
    this.selectionBindGroup = device.createBindGroup({
      label: `${this.name} Bind Group`,
      layout: this.pipeline.getBindGroupLayout(1),
      entries: [
        {
          binding: 0,
          resource: {
            buffer: this.selectionBuffer.buffer,
          },
        },
      ],
    });

    this.vertexBuffer = device.createBuffer({
      label: "SelectionPass VB",
      size: CUBE_VERTICES.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(this.vertexBuffer, 0, CUBE_VERTICES);

    this.indexBuffer = device.createBuffer({
      label: "SelectionPass IB",
      size: CUBE_INDICES.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(this.indexBuffer, 0, CUBE_INDICES);

    // Color
    this.uniformData[4] = 1;
    this.uniformData[5] = 1;
    this.uniformData[6] = 1;
    this.uniformData[7] = 1;
  }

  getPipeline(): GPURenderPipeline {
    return this.pipeline;
  }

  setBindGroup(frameBindGroup: GPUBindGroup): void {
    this.frameBindGroup = frameBindGroup;
  }

  setTarget(block: readonly [number, number, number] | null): void {
    if (!block) {
      this.hasTarget = false;
      return;
    }

    this.hasTarget = true;
    this.uniformData[0] = block[0];
    this.uniformData[1] = block[1];
    this.uniformData[2] = block[2];

    this.selectionBuffer.write(this.device, this.uniformData);
  }

  onResize(_w: number, _h: number): void {}

  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void {
    // if (!this.hasTarget) return;

    const selectionView = resources.get(RenderResource.GBUFFER_SELECTION);
    const depthView = resources.get(RenderResource.GBUFFER_DEPTH);
    if (!selectionView || !depthView) {
      Logger.error(`${this.name} missing required resource views`);
      return;
    }

    this.lastDrawCallCount = 0;

    const descriptor: GPURenderPassDescriptor = {
      label: `${this.name} Render Pass`,
      colorAttachments: [
        {
          view: selectionView,
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
        },
      ],
      depthStencilAttachment: {
        view: depthView,
        depthReadOnly: true,
      },
    };

    const pass = this.timestamp.beginRenderPass(encoder, descriptor, this.name);

    if (this.hasTarget) {
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, this.frameBindGroup);
      pass.setBindGroup(1, this.selectionBindGroup);

      pass.setVertexBuffer(0, this.vertexBuffer);
      pass.setIndexBuffer(this.indexBuffer, "uint16");
      pass.drawIndexed(CUBE_INDICES.length);

      this.lastDrawCallCount++;
    }

    pass.end();

    FrameStats.increment(FrameStats.KEY.DRAW_CALLS, this.lastDrawCallCount);
  }

  onDestroy(): void {
    this.vertexBuffer.destroy();
    this.indexBuffer.destroy();
    this.selectionBuffer.destroy();
  }

  //   === Private Helper ===
  private buildPipeline(
    device: GPUDevice,
    format: GPUTextureFormat,
  ): GPURenderPipeline {
    const shaderModule = device.createShaderModule({
      label: `${this.name} Shader Module`,
      code: SelectionWGSLModule,
    });

    return device.createRenderPipeline({
      label: `${this.name} Pipeline`,
      layout: "auto",
      vertex: {
        module: shaderModule,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: 3 * Float32Array.BYTES_PER_ELEMENT,
            attributes: [
              {
                shaderLocation: 0,
                offset: 0,
                format: "float32x3", // localPos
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
            format,
            blend: {
              color: {
                srcFactor: "src-alpha",
                dstFactor: "one-minus-src-alpha",
                operation: "add",
              },
              alpha: {
                srcFactor: "one",
                dstFactor: "one-minus-src-alpha",
                operation: "add",
              },
            },
          },
        ],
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
