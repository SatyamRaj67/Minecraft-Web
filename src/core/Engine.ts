import { assert } from "../debug/Assert";
import { DebugOverlay } from "../debug/DebugOverlay";
import { FrameStats } from "../debug/stats/FrameStats";
import { Logger } from "../debug/Logger";
import { GPUContext } from "../gpu/gpuContext";
import { Renderer } from "../renderer/Renderer";
import { InputManager } from "./input/InputManager";
import { Player } from "./player/Player";
import { Aside } from "../debug/Aside";
import { globalBus } from "./events/EventBus";
import { DebugPanels } from "../debug/DebugPanels";
import { World } from "./world/World";
import { renderSettings } from "../renderer/RenderSettings";
import { BlockInteractor } from "./world/BlockInteractor";
import { VoxelPhysics } from "./physics/VoxelPhysics";

export interface EngineConfig {
  canvas: HTMLCanvasElement;
  aside: HTMLElement;
  powerPreference: GPUPowerPreference;
}

export class Engine {
  private running: boolean = false;
  private lastTimestamp: number = 0;
  private rafHandle: number | null = null;

  private resizeObserver: ResizeObserver | null = null;

  private player!: Player;
  private inputManager!: InputManager;

  private aside!: Aside;
  private debugOverlay!: DebugOverlay;

  private world!: World;
  private interactor!: BlockInteractor;

  private physics!: VoxelPhysics;

  private renderer!: Renderer;

  async init(config: EngineConfig): Promise<void> {
    Logger.info("Engine: initializing...");

    const gpu = await GPUContext.create({
      canvas: config.canvas,
      powerPreference: config.powerPreference,
      validation: __DEV__,
    });

    this.inputManager = new InputManager(config.canvas);
    this.player = new Player(this.inputManager);

    this.world = new World(gpu.device);

    this.interactor = new BlockInteractor(
      config.canvas,
      this.world,
      this.player,
    );

    this.physics = new VoxelPhysics(this.world);

    // === Aside ===
    this.aside = new Aside(config.aside, gpu.device, gpu.format);

    // ===  Renderer ===
    this.renderer = new Renderer(
      gpu.device,
      gpu.context,
      gpu.format,
      this.world,
      this.player,
      this.aside,
    );
    await this.renderer.init(config.canvas.width, config.canvas.height);

    // === Debug Overlay ===
    this.debugOverlay = new DebugOverlay(config.canvas.parentElement);
    const debugPanels = new DebugPanels(this.debugOverlay);
    debugPanels.PlayerPlugin(this.player);
    debugPanels.WorldPlugin(this.world);
    debugPanels.LightingPlugin();

    // === Canvas Resize Observer ===
    this.resizeObserver = new ResizeObserver(() => {
      const w = config.canvas.clientWidth * devicePixelRatio;
      const h = config.canvas.clientHeight * devicePixelRatio;

      if (w === config.canvas.width && h === config.canvas.height) return;

      config.canvas.width = w;
      config.canvas.height = h;
      globalBus.emit("engine:resize", w, h);
    });
    this.resizeObserver.observe(config.canvas);

    globalBus.emit("engine:init");

    Logger.info("Engine: initialized successfully");
  }

  //   === Game Loop ===
  start(): void {
    assert(!this.running, "Engine is already running");
    this.running = true;
    this.lastTimestamp = performance.now();
    this.rafHandle = requestAnimationFrame((ts) => this.loop(ts));
    Logger.info("Engine: Game Loop started");
  }

  stop(): void {
    this.running = false;
    if (this.rafHandle !== null) {
      cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
    Logger.info("Engine: Game Loop stopped");
  }

  private loop(timestamp: number): void {
    if (!this.running) return;

    let dt = (timestamp - this.lastTimestamp) / 1000; // seconds
    this.lastTimestamp = timestamp;

    if (dt > 0.1) dt = 0.1; // clamp to 100ms
    FrameStats.beginFrame();

    this.player.update(dt);
    this.physics.step(this.player, dt);
    this.debugOverlay.update();
    if (!renderSettings.freezeFrustum) {
      this.world.update(this.player.position);
    }

    const hit = this.interactor.update();
    this.renderer.setSelectedBlock(hit ? hit.block : null);

    this.renderer.update();

    this.inputManager.endFrame();
    FrameStats.endFrame();
    this.rafHandle = requestAnimationFrame((ts) => this.loop(ts));
  }

  destroy(): void {
    this.stop();

    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    this.interactor.destroy();
    this.renderer.destroy();
    this.debugOverlay.destroy();
    this.inputManager.destroy();
    this.world.destroy();
    this.aside.destroy();

    globalBus.clear();
    Logger.info("Engine: destroyed");
  }
}
