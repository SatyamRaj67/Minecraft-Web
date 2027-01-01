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
import { InputRouter } from "./input/InputRouter";
import { Camera } from "./camera/Camera";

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
  private camera!: Camera;
  private inputManager!: InputManager;
  private inputRouter!: InputRouter;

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
    this.inputRouter = new InputRouter(this.inputManager);

    const gameplayInput = this.inputRouter.createContext({
      name: "gameplay",
      priority: 10,
      blocksLower: true,
      pointerLock: "require",
      enabled: true,
    });

    const uiInput = this.inputRouter.createContext({
      name: "ui",
      priority: 30,
      blocksLower: true,
      pointerLock: "release",
      enabled: false,
    });

    const debugInput = this.inputRouter.createContext({
      name: "debug",
      priority: 100,
      blocksLower: false,
      pointerLock: "inherit",
      enabled: true,
    });

    gameplayInput.onPressed("toggleInventory", () => uiInput.setEnabled(true));
    uiInput.onPressed("toggleInventory", () => uiInput.setEnabled(false));
    uiInput.onPressed("pause", () => uiInput.setEnabled(false));
    debugInput.onPressed("toggleAside", () => this.aside.toggle());
    debugInput.onPressed(
      "toggleFreezeFrustum",
      () => (renderSettings.freezeFrustum = !renderSettings.freezeFrustum),
    );

    this.camera = new Camera();
    this.player = new Player(gameplayInput, this.camera);
    this.world = new World(gpu.device);
    this.physics = new VoxelPhysics(this.world);
    this.interactor = new BlockInteractor(
      gameplayInput,
      this.world,
      this.player,
      this.camera,
    );

    // === Aside ===
    this.aside = new Aside(config.aside, gpu.device, gpu.format, debugInput);

    // ===  Renderer ===
    this.renderer = new Renderer(
      gpu.device,
      gpu.context,
      gpu.format,
      this.world,
      this.player,
      this.camera,
      this.aside,
    );
    await this.renderer.init(config.canvas.width, config.canvas.height);

    // === Debug Overlay ===
    this.debugOverlay = new DebugOverlay(
      config.canvas.parentElement,
      debugInput,
    );
    const debugPanels = new DebugPanels(this.debugOverlay, debugInput);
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

    this.inputRouter.dispatch();
    this.player.update(dt);
    this.physics.step(this.player, dt);
    this.player.syncCamera(dt);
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
