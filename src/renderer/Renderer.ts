import { RenderGraph } from "./graph/RenderGraph";
import { FrameStats } from "../debug/stats/FrameStats";
import { Logger } from "../debug/Logger";
import { Player } from "../core/player/Player";
import { mat4 } from "wgpu-matrix";
import Timestamp from "./Timestamp";
import { Textures } from "./Textures";
import {
  GPU_COLOR_FORMAT,
  GPU_DEPTH_FORMAT,
  GPU_SHADOW_FORMAT,
} from "../gpu/gpuLimits";
import type { Aside } from "../debug/Aside";

import { GeometryPass } from "./passes/GeometryPass";
import { WireframePass } from "./passes/WireframePass";
import { DebugPass } from "./passes/DebugPass";

import { createUniformBuffer, type GpuBuffer } from "../gpu/gpuBuffer";
import {
  GeometryFrameBinding,
  GeometryGroup,
  GeometryMaterialBinding,
  GeometryObjectBinding,
  RenderResource,
  WireframeFrameBinding,
  WireframeGroup,
  WireframeObjectBinding,
} from "./Constants";
import { LightingPass } from "./passes/LightingPass";
import { SHADOW_MAP_SIZE, ShadowPass } from "./passes/ShadowPass";
import { globalBus, type Unsubscribe } from "../core/events/EventBus";
import { getSunDir, renderSettings } from "./RenderSettings";
import type { World } from "../core/world/World";
import { Frustum } from "./Frustum";
import { TEXTURE_LAYERS } from "../core/world/BlockRegistry";
import { SelectionPass } from "./passes/SelectionPass";
import type { Camera } from "../core/camera/Camera";

export class Renderer {
  private graph: RenderGraph;
  private width: number = 1;
  private height: number = 1;

  private geometryPass: GeometryPass;
  private shadowPass: ShadowPass;
  private wireframePass: WireframePass;
  private lightingPass: LightingPass;
  private selectionPass: SelectionPass;
  private debugPass: DebugPass;

  private frameUniformBuffer!: GpuBuffer;
  private objectUniformBuffer!: GpuBuffer;

  private textureBindGroup!: GPUBindGroup;
  private textures: Textures;
  private texture!: GPUTexture;

  private frustumFrozen = false;
  private readonly cameraFrustum = new Frustum();
  private readonly shadowFrustum = new Frustum();

  private timestamp!: Timestamp;

  private unsubs: Unsubscribe[] = [];

  constructor(
    private device: GPUDevice,
    private context: GPUCanvasContext,
    private format: GPUTextureFormat,
    private world: World,
    private player: Player,
    private camera: Camera,
    private aside: Aside,
  ) {
    this.world = world;
    this.player = player;
    this.camera = camera;
    this.aside = aside;

    this.graph = new RenderGraph(device, 1, 1);
    this.textures = new Textures(device);

    this.geometryPass = new GeometryPass();
    this.shadowPass = new ShadowPass();
    this.wireframePass = new WireframePass();
    this.lightingPass = new LightingPass();
    this.selectionPass = new SelectionPass();
    this.debugPass = new DebugPass();

    // === Timestamp ===
    this.timestamp = new Timestamp(this.device);

    // === Subscribe to events ===
    this.unsubs.push(
      globalBus.on("engine:resize", (w, h) => {
        this.resize(w, h);
      }),
    );
  }

  async init(width: number, height: number): Promise<void> {
    this.width = width;
    this.height = height;

    this.geometryPass.onInit(this.device, this.format, this.timestamp);
    this.shadowPass.onInit(this.device, GPU_SHADOW_FORMAT, this.timestamp);
    this.wireframePass.onInit(this.device, GPU_COLOR_FORMAT, this.timestamp);
    this.wireframePass.onResize(width, height);
    this.lightingPass.onInit(this.device, GPU_COLOR_FORMAT, this.timestamp);
    this.selectionPass.onInit(this.device, GPU_COLOR_FORMAT, this.timestamp);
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

    this.texture = await this.textures.createTextureArray(TEXTURE_LAYERS);

    // === Geometry Pass Bind Groups ===
    this.buildBindGroupLayouts();

    this.graph.updateSwapchainSize(width, height);
    Logger.info(`Renderer: initialized ${width}x${height}`);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;

    // Had to use this.width and height CUZ STUPID INTELLIGENCE TELLING ME, OH YOU GOT WIDTH HEIGHT NEVER USED.. YES WHAT WILL YOU DO?? DRY ABOUT IT???
    this.camera.setAspect(this.width, this.height);

    this.geometryPass.onResize(width, height);
    this.shadowPass.onResize(width, height);
    this.wireframePass.onResize(width, height);
    this.lightingPass.onResize(width, height);
    this.selectionPass.onResize(width, height);
    this.debugPass.onResize(width, height);
    this.graph.updateSwapchainSize(width, height);

    Logger.verbose("Renderer", `Resized to ${width}x${height}`);
  }

  update(): void {
    this.buildFrameBuffer();
    this.buildObjectBuffer();
    this.setChunks();

    this.graph.reset();

    const outputs: Array<{ handle: string; mode: number }> = [
      { handle: RenderResource.SWAPCHAIN, mode: this.aside.activeMode },
    ];

    const previewViews = new Map<string, GPUTextureView>();

    if (this.aside.isActive) {
      this.aside.previewSlots.forEach((slot) => {
        const handle = `${slot.label}`;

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
      handle: RenderResource.SWAPCHAIN,
      format: this.format,
    });
    this.graph.declareResource({
      handle: RenderResource.GBUFFER_ALBEDO,
      format: GPU_COLOR_FORMAT,
    });
    this.graph.declareResource({
      handle: RenderResource.GBUFFER_NORMAL,
      format: GPU_COLOR_FORMAT,
    });
    this.graph.declareResource({
      handle: RenderResource.GBUFFER_DEPTH,
      format: GPU_DEPTH_FORMAT,
    });
    this.graph.declareResource({
      handle: RenderResource.GBUFFER_WIREFRAME,
      format: GPU_COLOR_FORMAT,
    });
    this.graph.declareResource({
      handle: RenderResource.GBUFFER_SELECTION,
      format: GPU_COLOR_FORMAT,
    });
    this.graph.declareResource({
      handle: RenderResource.SHADOW_MAP,
      format: GPU_SHADOW_FORMAT,
      width: SHADOW_MAP_SIZE,
      height: SHADOW_MAP_SIZE,
    });
    this.graph.declareResource({
      handle: RenderResource.LIT_COLOR,
      format: GPU_COLOR_FORMAT,
    });

    this.graph.addPass({
      name: "GeometryPass",
      pass: this.geometryPass,
      reads: [],
      writes: [
        RenderResource.GBUFFER_ALBEDO,
        RenderResource.GBUFFER_NORMAL,
        RenderResource.GBUFFER_DEPTH,
      ],
    });

    const needsWireframePass = outputs.some((output) => output.mode === 2);

    if (needsWireframePass) {
      this.graph.addPass({
        name: "WireframePass",
        pass: this.wireframePass,
        reads: [RenderResource.GBUFFER_DEPTH],
        writes: [RenderResource.GBUFFER_WIREFRAME],
      });
    }

    this.graph.addPass({
      name: "ShadowPass",
      pass: this.shadowPass,
      reads: [],
      writes: [RenderResource.SHADOW_MAP],
    });

    this.graph.addPass({
      name: "LightingPass",
      pass: this.lightingPass,
      reads: [
        RenderResource.GBUFFER_ALBEDO,
        RenderResource.GBUFFER_NORMAL,
        RenderResource.GBUFFER_DEPTH,
        RenderResource.SHADOW_MAP,
      ],
      writes: [RenderResource.LIT_COLOR],
    });

    this.graph.addPass({
      name: "SelectionPass",
      pass: this.selectionPass,
      reads: [RenderResource.GBUFFER_DEPTH],
      writes: [RenderResource.GBUFFER_SELECTION],
    });

    this.graph.addPass({
      name: "DebugPass",
      pass: this.debugPass,
      reads: [
        RenderResource.LIT_COLOR,
        RenderResource.GBUFFER_ALBEDO,
        RenderResource.GBUFFER_NORMAL,
        RenderResource.GBUFFER_DEPTH,
        RenderResource.GBUFFER_WIREFRAME,
        RenderResource.GBUFFER_SELECTION,
        RenderResource.SHADOW_MAP,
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
        .then((timing) => {
          FrameStats.set(FrameStats.KEY.GPU_FRAME_NS, timing.totalPassNs);
          FrameStats.setGpuPassTimings(timing.passes);
        })
        .catch((error: unknown) => {
          Logger.warn("Renderer: GPU timestamp readback failed", { error });
        });
    }

    FrameStats.setGauge(FrameStats.KEY.VRAM_BYTES, this.estimateVRAMUsage());
  }

  setChunks(): void {
    const chunks = this.world.getRenderableChunks();

    this.geometryPass.setChunks(chunks);
    this.shadowPass.setChunks(chunks);
    this.wireframePass.setChunks(chunks);
  }

  destroy(): void {
    this.graph.destroy();
    this.texture.destroy();
    this.timestamp.destroy();

    this.geometryPass.onDestroy();
    this.shadowPass.onDestroy();
    this.wireframePass.onDestroy();
    this.lightingPass.onDestroy();
    this.selectionPass.onDestroy();
    this.debugPass.onDestroy();

    this.frameUniformBuffer.destroy();
    this.objectUniformBuffer.destroy();

    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;

    Logger.info("Renderer: destroyed");
  }

  setSelectedBlock(block: readonly [number, number, number] | null): void {
    this.selectionPass.setTarget(block);
  }

  // === Private Helper ===
  private buildBindGroupLayouts(): void {
    const geometryPipeline = this.geometryPass.getPipeline();

    const frameBindGroup = this.device.createBindGroup({
      label: "Frame Bind Group",
      layout: geometryPipeline.getBindGroupLayout(GeometryGroup.FRAME),
      entries: [
        {
          binding: GeometryFrameBinding.UNIFORMS,
          resource: { buffer: this.frameUniformBuffer.buffer },
        },
      ],
    });

    const objectBindGroup = this.device.createBindGroup({
      label: "Object Bind Group",
      layout: geometryPipeline.getBindGroupLayout(GeometryGroup.OBJECT),
      entries: [
        {
          binding: GeometryObjectBinding.UNIFORMS,
          resource: {
            buffer: this.objectUniformBuffer.buffer,
          },
        },
      ],
    });

    this.textureBindGroup = this.device.createBindGroup({
      label: "Texture Bind Group",
      layout: geometryPipeline.getBindGroupLayout(GeometryGroup.MATERIAL),
      entries: [
        {
          binding: GeometryMaterialBinding.SAMPLER,
          resource: this.device.createSampler({
            magFilter: "nearest",
            minFilter: "nearest",
            addressModeU: "repeat",
            addressModeV: "repeat",
          }),
        },
        {
          binding: GeometryMaterialBinding.ALBEDO,
          resource: this.texture.createView({ dimension: "2d-array" }),
        },
      ],
    });

    const shadowObjectBindGroup = this.device.createBindGroup({
      label: "Shadow Object Bind Group",
      layout: this.shadowPass.getPipeline().getBindGroupLayout(1),
      entries: [
        { binding: 0, resource: { buffer: this.objectUniformBuffer.buffer } },
      ],
    });

    const wireframePipeline = this.wireframePass.getPipeline();
    const wireframeFrameBindGroup = this.device.createBindGroup({
      label: "Wireframe Frame Bind Group",
      layout: wireframePipeline.getBindGroupLayout(WireframeGroup.FRAME),
      entries: [
        {
          binding: WireframeFrameBinding.UNIFORMS,
          resource: { buffer: this.frameUniformBuffer.buffer },
        },
      ],
    });
    const wireframeObjectBindGroup = this.device.createBindGroup({
      label: "Wireframe Object Bind Group",
      layout: wireframePipeline.getBindGroupLayout(WireframeGroup.OBJECT),
      entries: [
        {
          binding: WireframeObjectBinding.UNIFORMS,
          resource: { buffer: this.objectUniformBuffer.buffer },
        },
      ],
    });

    const selectionPipeline = this.selectionPass.getPipeline();
    const selectionFrameBindGroup = this.device.createBindGroup({
      label: "SelectionPass Frame Bind Group",
      layout: selectionPipeline.getBindGroupLayout(0),
      entries: [
        {
          binding: 0,
          resource: {
            buffer: this.frameUniformBuffer.buffer,
          },
        },
      ],
    });

    this.geometryPass.setBindGroups(
      frameBindGroup,
      objectBindGroup,
      this.textureBindGroup,
    );
    this.shadowPass.setObjectBindGroup(shadowObjectBindGroup);
    this.wireframePass.setBindGroups(
      wireframeFrameBindGroup,
      wireframeObjectBindGroup,
    );
    this.selectionPass.setBindGroup(selectionFrameBindGroup);

    Logger.verbose("Renderer", "Bind groups created for GeometryPass");
  }

  private buildFrameBuffer(): void {
    const viewMatrix = this.camera.viewMatrix;
    const projectionMatrix = this.camera.projectionMatrix;
    const viewProjMatrix = this.camera.viewProjMatrix;
    const invViewProjMatrix = this.camera.invViewProjMatrix;

    const frameData = new Float32Array(32);
    frameData.set(viewMatrix, 0);
    frameData.set(projectionMatrix, 16);
    this.frameUniformBuffer.write(this.device, frameData);

    const sunDir: readonly [number, number, number] = getSunDir(renderSettings);
    const cameraPos = this.player.PlayerSnap.position;

    const lightViewProj = this.shadowPass.updateLightMatrix(
      cameraPos,
      sunDir,
      renderSettings.shadowHalfExtent, // halfExtent: covers 128x128 world units
      renderSettings.shadowHalfExtent * 2, // depthHalfExtent: 256x256 world units in depth
    );

    this.lightingPass.setUniforms({
      invViewProj: invViewProjMatrix,
      lightViewProj,
      cameraPosition: this.player.PlayerSnap.position,
      sunDir,
      sunIntensity: renderSettings.sunIntensity,
      sunColor: [
        renderSettings.sunColor.r,
        renderSettings.sunColor.g,
        renderSettings.sunColor.b,
      ],
      ambientIntensity: renderSettings.ambientIntensity,
      skyColor: [
        renderSettings.skyColor.r,
        renderSettings.skyColor.g,
        renderSettings.skyColor.b,
      ],
      groundColor: [
        renderSettings.groundColor.r,
        renderSettings.groundColor.g,
        renderSettings.groundColor.b,
      ],
      aoStrength: renderSettings.aoStrength,
      shadowNormalBias: renderSettings.shadowNormalBias,
      shadowStrength: renderSettings.shadowStrength,
      fogStart: renderSettings.fogStart,
      fogEnd: renderSettings.fogEnd,
    });

    if (!renderSettings.freezeFrustum) {
      this.cameraFrustum.setFromViewProj(viewProjMatrix);
      if (this.frustumFrozen) {
        this.wireframePass.setFrozenFrustum(null);
        this.frustumFrozen = false;
      }
    } else if (!this.frustumFrozen) {
      const corners = this.cameraFrustum.extractCorners(invViewProjMatrix);
      this.wireframePass.setFrozenFrustum(corners);
      this.frustumFrozen = true;
    }

    this.geometryPass.setFrustum(this.cameraFrustum);
    this.wireframePass.setFrustum(this.cameraFrustum);

    this.shadowFrustum.setFromViewProj(lightViewProj);
    this.shadowPass.setFrustum(this.shadowFrustum);
  }

  private buildObjectBuffer(): void {
    const modelMatrix = mat4.identity();

    const objectData = new Float32Array(16);
    objectData.set(modelMatrix, 0);
    this.objectUniformBuffer.write(this.device, objectData);
  }

  private estimateVRAMUsage(): number {
    let total = 0;
    total += this.world.chunks.estimateVRAMUsage();
    if (this.frameUniformBuffer) total += this.frameUniformBuffer.byteSize;
    if (this.objectUniformBuffer) total += this.objectUniformBuffer.byteSize;
    if (this.texture)
      total +=
        this.texture.width *
        this.texture.height *
        this.texture.depthOrArrayLayers *
        4;
    return total;
  }
}
