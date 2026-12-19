import { assert } from "../debug/Assert";
import { DebugOverlay } from "../debug/DebugOverlay";
import { FrameStats } from "../debug/stats/FrameStats";
import { Logger } from "../debug/Logger";
import { GPUContext } from "../gpu/gpuContext";
import { Renderer } from "../renderer/Renderer";
import { InputManager } from "./input/InputManager";
import { Player } from "./player/Player";
import { World } from "./world/World";
import { mesh } from "./world/mesher/NaiveMesher";
import { Aside } from "../debug/Aside";

export interface EngineConfig {
  canvas: HTMLCanvasElement;
  aside: HTMLElement;
  powerPreference: GPUPowerPreference;
}

export class Engine {
  private running: boolean = false;
  private lastTimestamp: number = 0;
  private rafHandle: number | null = null;

  private player!: Player;
  private inputManager!: InputManager;

  private aside!: Aside;
  private debugOverlay!: DebugOverlay;

  private world!: World;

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

    // === Aside ===
    this.aside = new Aside(
      config.aside,
      this.inputManager,
      gpu.device,
      gpu.format,
    );

    // ===  Renderer ===
    this.renderer = new Renderer(
      gpu.device,
      gpu.context,
      gpu.format,
      this.player,
      this.aside,
    );
    await this.renderer.init(config.canvas.width, config.canvas.height);

    const meshData = mesh(this.world);
    this.renderer.setMesh(meshData);

    // === Debug Overlay ===
    this.debugOverlay = new DebugOverlay(
      config.canvas.parentElement ?? document.body,
      this.inputManager,
      this.player,
      this.world,
    );
    this.debugOverlay.resize(
      config.canvas.clientWidth,
      config.canvas.clientHeight,
    );

    // === Canvas Resize Observer ===
    const resizeObserver = new ResizeObserver(() => {
      const w = config.canvas.clientWidth * devicePixelRatio;
      const h = config.canvas.clientHeight * devicePixelRatio;

      config.canvas.width = w;
      config.canvas.height = h;
      this.renderer.resize(w, h);
      this.debugOverlay.resize(w, h);
    });
    resizeObserver.observe(config.canvas);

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
    this.debugOverlay.update();
    this.renderer.update();
    this.aside.update();

    this.inputManager.endFrame();
    FrameStats.endFrame();
    this.rafHandle = requestAnimationFrame((ts) => this.loop(ts));
  }

  destroy(): void {
    this.stop();

    this.renderer.destroy();
    this.debugOverlay.destroy();

    Logger.info("Engine: destroyed");
  }
}
