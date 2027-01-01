import { FrameStats } from "./stats/FrameStats";
import { Logger } from "./Logger";
import { type Unsubscribe } from "../core/events/EventBus";
import { FolderApi, Pane } from "tweakpane";
import * as EssentialsPlugin from "@tweakpane/plugin-essentials";
import type { BindingApi } from "@tweakpane/core";
import type { InputContext } from "../core/input/InputRouter";

type TimeUnit = "ns" | "us" | "ms" | "s";

export const DEBUG_OVERLAY_UPDATE_INTERVAL = 100; // ms

const secondsPerUnit: Record<TimeUnit, number> = {
  ns: 1e-9,
  us: 1e-6,
  ms: 1e-3,
  s: 1,
};

export class DebugOverlay {
  private container: HTMLDivElement;
  private pane: Pane;
  private visible = true;

  private lastUpdateMs = 0;

  private gpuPassFolder!: FolderApi;
  private readonly gpuPassState: Record<string, string> = {};
  private readonly gpuPassBinding = new Map<string, BindingApi>();

  private plugins: Array<() => void> = [];

  private readonly debugInput: InputContext;
  private unsubs: Unsubscribe[] = [];

  private readonly graphs = {
    fps: 0,
    gpuMs: 0,
  };

  private readonly stats = {
    frame: "#0",
    fps: "0.0",
    cpu: "0.00 ms",
    gpu: "0.00 ms",
    total: "0.00 ms",
    drawCalls: "0",
    triangles: "0",
    chunkDraws: "0",
    culledChunks: "0",
    vram: "0.0 MB",
    jsHeap: "0.0 MB",
  };

  constructor(
    parentElement: HTMLElement | null = null,
    debugInput: InputContext,
  ) {
    this.debugInput = debugInput;
    this.container = document.createElement("div");
    this.container.style.position = "absolute";
    this.container.style.top = "10px";
    this.container.style.left = "10px";
    this.container.style.zIndex = "1000";
    this.container.style.width = "300px";
    if (parentElement) {
      parentElement.appendChild(this.container);
    }

    this.pane = new Pane({
      title: "Engine Debug (F3)",
      container: this.container,
    });

    this.pane.registerPlugin(EssentialsPlugin);

    // === Performance Folder ===
    const perfFolder = this.pane.addFolder({
      title: "Performance",
    });
    const perfTabs = perfFolder.addTab({
      pages: [{ title: "Frame" }, { title: "GPU" }],
    });
    const frameTab = perfTabs.pages[0]!;
    frameTab.addBinding(this.graphs, "fps", {
      readonly: true,
      label: "FPS",
      view: "graph",
      min: 0,
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    frameTab.addBinding(this.stats, "fps", {
      readonly: true,
      label: "FPS",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    frameTab.addBinding(this.stats, "cpu", {
      readonly: true,
      label: "CPU",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    frameTab.addBinding(this.stats, "gpu", {
      readonly: true,
      label: "GPU",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    frameTab.addBinding(this.stats, "total", {
      readonly: true,
      label: "TOTAL",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    frameTab.addBinding(this.stats, "frame", {
      readonly: true,
      label: "Frame #",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });

    const gpuTab = perfTabs.pages[1]!;
    gpuTab.addBinding(this.graphs, "gpuMs", {
      readonly: true,
      label: "GPU (ms)",
      view: "graph",
      min: 0,
      max: 16.6,
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    this.gpuPassFolder = gpuTab.addFolder({
      title: "Passes",
      expanded: true,
    });

    // === Render & Memory Folder ===
    const renderAndMemoryFolder = this.pane.addFolder({
      title: "Render & Memory",
    });
    const renderAndMemoryTabs = renderAndMemoryFolder.addTab({
      pages: [{ title: "Render" }, { title: "Memory" }, { title: "Chunk" }],
    });
    const renderFolder = renderAndMemoryTabs.pages[0]!;
    const memoryFolder = renderAndMemoryTabs.pages[1]!;
    const chunkFolder = renderAndMemoryTabs.pages[2]!;

    renderFolder.addBinding(this.stats, "drawCalls", {
      readonly: true,
      label: "Draw Calls",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    renderFolder.addBinding(this.stats, "triangles", {
      readonly: true,
      label: "Triangles",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    memoryFolder.addBinding(this.stats, "vram", {
      readonly: true,
      label: "VRAM est.",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    memoryFolder.addBinding(this.stats, "jsHeap", {
      readonly: true,
      label: "JS Heap",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    chunkFolder.addBinding(this.stats, "chunkDraws", {
      readonly: true,
      label: "Chunk Draws",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    chunkFolder.addBinding(this.stats, "culledChunks", {
      readonly: true,
      label: "Culled Chunks",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });

    this.unsubs.push(
      this.debugInput.onPressed("toggleDebug", () => this.toggle()),
    );

    Logger.info("DebugOverlay: initialized");
  }

  toggle(): void {
    this.visible = !this.visible;
    this.pane.hidden = !this.visible;
    Logger.verbose("DebugOverlay", `Overlay visibility: ${this.visible}`);
  }

  /**
   * Allows other systems to add live controls
   * @param title Title of the folder
   * @param expanded boolean
   * @returns Added FolderApi
   */
  addFolder(title: string, expanded: boolean = false): FolderApi {
    return this.pane.addFolder({ title, expanded });
  }

  /** */
  addPlugin(fn: () => void): void {
    this.plugins.push(fn);
  }

  update(): void {
    if (!this.visible) return;
    const now = performance.now();
    if (now - this.lastUpdateMs < DEBUG_OVERLAY_UPDATE_INTERVAL) return;
    this.lastUpdateMs = now;

    // === Frame Snapshot ===
    const frameSnap = FrameStats.snapshot();
    const smooth = frameSnap.smooth;
    const raw = frameSnap.raw;
    const K = FrameStats.KEY;

    const deltaMs = raw[K.FRAME_DELTA_MS] ?? 0;
    const gpuNs = smooth[K.GPU_FRAME_NS] ?? 0;
    this.graphs.fps = deltaMs > 0 ? 1000 / deltaMs : 0;
    this.graphs.gpuMs = (gpuNs * secondsPerUnit["ns"]) / secondsPerUnit["ms"];

    const cpuMs = smooth[K.CPU_FRAME_MS] ?? 0;
    const totalMs = cpuMs + this.graphs.gpuMs;

    this.stats.frame = `#${frameSnap.frameNumber}`;
    this.stats.fps = deltaMs > 0 ? `${(1000 / deltaMs).toFixed(1)} FPS` : "∞";
    this.stats.cpu = this.frameStr(cpuMs, "ms", "ms");
    this.stats.gpu = this.frameStr(gpuNs, "ns");
    this.stats.total = `${this.frameStr(totalMs, "ms", "ms")} (${
      totalMs > 0 ? (1000 / totalMs).toFixed(0) : "∞"
    } FPS)`;

    this.stats.drawCalls = String(raw[K.DRAW_CALLS] ?? 0);
    this.stats.triangles = this.unitStr(raw[K.TRIANGLES] ?? 0);

    this.stats.chunkDraws = String(raw[K.CHUNK_DRAWS] ?? 0);
    this.stats.culledChunks = String(raw[K.CULLED_CHUNKS] ?? 0);

    this.stats.vram = this.memoryStr(raw[K.VRAM_BYTES] ?? 0);
    this.stats.jsHeap = this.memoryStr(raw[K.JS_HEAP_BYTES] ?? 0);

    this.syncGpuPasses(frameSnap.gpuPasses);

    for (const fn of this.plugins) fn();
  }

  destroy(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
    this.gpuPassBinding.clear();
    this.plugins.length = 0;
    this.pane.dispose();
    this.container.remove();
    Logger.info("DebugOverlay: destroyed");
  }

  private unitStr(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
    return String(Math.round(n));
  }

  private memoryStr(bytes: number): string {
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  private frameStr(
    value: number,
    inputUnit: TimeUnit = "ms",
    outputUnit?: TimeUnit,
  ): string {
    const seconds = value * secondsPerUnit[inputUnit];

    if (outputUnit) {
      return `${(seconds / secondsPerUnit[outputUnit]).toFixed(2)} ${outputUnit}`;
    }
    if (Math.abs(seconds) >= 1) return `${seconds.toFixed(2)} s`;

    const ms = seconds * 1_000;
    if (Math.abs(ms) >= 1) return `${ms.toFixed(2)} ms`;

    const us = seconds * 1_000_000;
    if (Math.abs(us) >= 1) return `${us.toFixed(2)} us`;

    return `${(seconds * 1_000_000_000).toFixed(2)} ns`;
  }

  private syncGpuPasses(
    passes: readonly { label: string; smoothDurationNs: number }[],
  ): void {
    const activeLabels = new Set<string>();

    for (const pass of passes) {
      activeLabels.add(pass.label);
      this.gpuPassState[pass.label] = this.frameStr(
        pass.smoothDurationNs,
        "ns",
      );

      if (!this.gpuPassBinding.has(pass.label)) {
        const binding = this.gpuPassFolder.addBinding(
          this.gpuPassState,
          pass.label,
          {
            readonly: true,
            label: pass.label,
            interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
          },
        );
        this.gpuPassBinding.set(pass.label, binding);
      }
    }

    for (const [label, binding] of this.gpuPassBinding) {
      if (!activeLabels.has(label)) {
        binding.dispose();
        this.gpuPassBinding.delete(label);
        delete this.gpuPassState[label];
      }
    }
  }
}
