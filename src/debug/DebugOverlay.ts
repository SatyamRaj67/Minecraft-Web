import type { InputManager } from "../core/input/InputManager";
import { assert } from "./Assert";
import { FrameStats } from "./stats/FrameStats";
import { Logger } from "./Logger";
import type { Player } from "../core/player/Player";
import type { World } from "../core/world/World";

const FRAME_MS_GREEN = 10; // < 10ms: good
const FRAME_MS_YELLOW = 16; // < 16ms: acceptable
//  >16ms: red (approaching over 16.6ms budget)

const PANEL_BG = "#1e1e1edd";
const COLOR_GREEN = "#90be6d";
const COLOR_YELLOW = "#f9c74f";
const COLOR_RED = "#f94144";
const COLOR_WHITE = "#d4d4d4";
const COLOR_GREY = "#888888";
const FONT = '13px "JetBrains Mono", "Fira Code", monospace';

type TimeUnit = "ns" | "us" | "ms" | "s";

const secondsPerUnit: Record<TimeUnit, number> = {
  ns: 1e-9,
  us: 1e-6,
  ms: 1e-3,
  s: 1,
};

export class DebugOverlay {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private visible = true;

  private inputManager: InputManager;
  private player: Player;
  private world: World;

  constructor(
    parentElement: HTMLElement,
    inputManager: InputManager,
    player: Player,
    world: World,
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.style.zIndex = "10000";
    this.canvas.style.pointerEvents = "none";
    this.canvas.style.position = "absolute";
    this.canvas.style.top = "0";
    this.canvas.style.left = "0";
    parentElement.appendChild(this.canvas);

    const ctx = this.canvas.getContext("2d");
    assert(ctx !== null, "Failed to get 2D context for debug overlay canvas", {
      canvas: this.canvas,
    });
    this.ctx = ctx!;

    this.inputManager = inputManager;
    this.player = player;
    this.world = world;

    Logger.info("DebugOverlay: initialized (press F3 to toggle)");
  }

  toggle(): void {
    this.visible = !this.visible;
    if (!this.visible) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    Logger.verbose("DebugOverlay", `Overlay visibility: ${this.visible}`);
  }

  get isVisible(): boolean {
    return this.visible;
  }

  resize(width: number, height: number): void {
    this.canvas.width = width;
    this.canvas.height = height;
  }

  update(): void {
    if (this.inputManager.wasPressed("Key:F3")) this.toggle();
    if (!this.visible) return;

    const ctx = this.ctx;

    // === Frame Snapshot ===
    const frameSnap = FrameStats.snapshot();
    const smooth = frameSnap.smooth;
    const raw = frameSnap.raw;

    // === Input Snapshot ===
    const inputSnap = this.inputManager.InputSnapshot;

    // === Player Snapshot ===
    const playerSnap = this.player.PlayerSnap;

    // === World Snapshot ===
    const worldSnap = this.world.worldSnapshot();

    // === Canvas Rendering ===
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.font = FONT;

    const K = FrameStats.KEY;

    const totalFrameTime =
      (smooth[K.CPU_FRAME_MS] ?? 0) + (smooth[K.GPU_FRAME_NS] ?? 0) / 1_000_000;

    const leftLines: Array<{ label: string; value: string; color?: string }> = [
      { label: "Frame", value: `#${frameSnap.frameNumber}`, color: COLOR_GREY },
      {
        label: "FPS",
        value: this.fpsStr(smooth[K.FRAME_DELTA_MS] ?? 0),
        color: this.fpsColor(smooth[K.FRAME_DELTA_MS] ?? 0, "ms"),
      },
      {
        label: "CPU",
        value: this.frameStr(smooth[K.CPU_FRAME_MS] ?? 0, "ms", "ms"),
        color: this.frameColor(smooth[K.CPU_FRAME_MS] ?? 0, "ms"),
      },
      {
        label: "GPU",
        value: this.frameStr(smooth[K.GPU_FRAME_NS] ?? 0, "ns"),
        color: this.frameColor(smooth[K.GPU_FRAME_NS] ?? 0, "ns"),
      },
      {
        label: "Total",
        value:
          this.frameStr(totalFrameTime, "ms", "ms") +
          " " +
          this.fpsStr(
            smooth[K.FRAME_DELTA_MS] ? 1000 / (smooth[K.FRAME_DELTA_MS] ?? 0) : 0,
          ) +
          " FPS",
        color: this.frameColor(totalFrameTime, "ms"), // ms
      },
      {
        label: "Draw Calls",
        value: String(raw[K.DRAW_CALLS] ?? 0),
      },
      { label: "Triangles", value: this.kStr(raw[K.TRIANGLES] ?? 0) },
      { label: "VRAM est.", value: this.mbStr(raw[K.VRAM_BYTES] ?? 0) },
      { label: "JS Heap", value: this.mbStr(raw[K.JS_HEAP_BYTES] ?? 0) },
      {
        label: "GC pauses",
        value: String(raw[K.GC_PAUSES] ?? 0),
        color: (raw[K.GC_PAUSES] ?? 0) > 0 ? COLOR_RED : COLOR_GREEN,
      },
      {
        label: "Position",
        value: `(${playerSnap.position[0].toFixed(1)}, ${playerSnap.position[1].toFixed(1)}, ${playerSnap.position[2].toFixed(1)})`,
      },
      {
        label: "Rotation",
        value: `(${playerSnap.rotation[0].toFixed(1)}°, ${playerSnap.rotation[1].toFixed(1)}°)`,
      },
      {
        label: "Held",
        value:
          inputSnap.held.length > 0
            ? Array.from(inputSnap.held).join(", ")
            : "None",
      },
      {
        label: "ChunkGen",
        value: worldSnap.chunkGenTime.toFixed(2) + " ms",
      },
    ];

    const lineH = 18;
    const padX = 10;
    const padY = 10;
    const panelW = 230;
    const panelH = leftLines.length * lineH + padY * 2;

    ctx.fillStyle = PANEL_BG;
    ctx.beginPath();
    ctx.roundRect(padX, padY, panelW, panelH, 4);
    ctx.fill();

    let y = padY + lineH;
    for (const line of leftLines) {
      const labelW = 80;
      ctx.fillStyle = COLOR_GREY;
      ctx.fillText(line.label.padEnd(10), padX + 8, y);

      ctx.fillStyle = line.color ?? COLOR_WHITE;
      ctx.fillText(line.value, padX + 8 + labelW, y);

      y += lineH;
    }

    // === GPU Pass Breakdown Panel ===
    if (frameSnap.gpuPasses.length > 0) {
      const gpuPanelY = padY + panelH + 8;
      const headerH = lineH;
      const barW = 54;

      const gpuPanelW = 290;
      const gpuPanelH = headerH + frameSnap.gpuPasses.length * lineH + padY * 2;

      const totalPassNs = frameSnap.gpuPasses.reduce(
        (sum, pass) => sum + pass.rawDurationNs,
        0,
      );

      ctx.fillStyle = PANEL_BG;
      ctx.beginPath();
      ctx.roundRect(padX, gpuPanelY, gpuPanelW, gpuPanelH, 4);
      ctx.fill();

      let py = gpuPanelY + lineH;

      // Header
      ctx.fillStyle = COLOR_GREY;
      ctx.fillText("GPU Passes", padX + 8, py);
      ctx.fillStyle = COLOR_WHITE;
      ctx.fillText(
        this.frameStr(totalPassNs, "ns", "ms"),
        padX + gpuPanelW - 80,
        py,
      );

      // Subtle divider
      ctx.strokeStyle = "#ffffff22";
      ctx.beginPath();
      ctx.moveTo(padX + 8, py + 5);
      ctx.lineTo(padX + gpuPanelW - 8, py + 8);
      ctx.stroke();

      py += lineH + 4;

      for (const pass of frameSnap.gpuPasses) {
        const share = totalPassNs > 0 ? pass.smoothDurationNs / totalPassNs : 0;
        const label = this.truncateStr(pass.label, 20);

        // Pass Label
        ctx.fillStyle = COLOR_GREY;
        ctx.fillText(label, padX + 8, py);

        // Mini-bar
        const barX = padX + 150;
        const barY = py - 9;

        ctx.fillStyle = "#ffffff22";
        ctx.fillRect(barX, barY, barW, 8);
        ctx.fillStyle = this.frameColor(pass.smoothDurationNs, "ns");
        ctx.fillRect(barX, barY, Math.max(1, Math.round(barW * share)), 8);

        ctx.fillStyle = COLOR_WHITE;
        ctx.fillText(
          this.frameStr(pass.smoothDurationNs, "ns"),
          padX + gpuPanelW - 80,
          py,
        );

        py += lineH;
      }
    }
  }

  destroy(): void {
    this.canvas.remove();
  }

  // === Private Helpers ===
  private fpsStr(deltaMs: number): string {
    if (deltaMs <= 0) return "∞";
    const fps = 1000 / deltaMs;
    return fps.toFixed(1);
  }

  private fpsColor(deltaMs: number, inputUnit: TimeUnit = "ms"): string {
    const ms = deltaMs * secondsPerUnit[inputUnit] * 1_000; // convert to ms

    if (ms < FRAME_MS_GREEN * 2) return COLOR_GREEN;
    if (ms < FRAME_MS_YELLOW * 2) return COLOR_YELLOW;
    return COLOR_RED;
  }

  private kStr(n: number): string {
    if (n >= 1_000_100) return (n / 1_000_000).toFixed(1) + "M";
    if (n >= 1_000) return (n / 1_000).toFixed(1) + "k";
    return String(Math.round(n));
  }

  private mbStr(bytes: number): string {
    return (bytes / 1024 / 1024).toFixed(1) + "MB";
  }

  private frameStr(
    value: number,
    inputUnit: TimeUnit = "ms",
    outputUnit?: TimeUnit,
  ): string {
    const seconds = value * secondsPerUnit[inputUnit];

    if (outputUnit) {
      const convertedValue = seconds / secondsPerUnit[outputUnit];
      return `${convertedValue.toFixed(2)} ${outputUnit}`;
    }

    if (Math.abs(seconds) >= 1) {
      return `${seconds.toFixed(2)} s`;
    }

    const milliseconds = seconds * 1_000;
    if (Math.abs(milliseconds) >= 1) {
      return `${milliseconds.toFixed(2)} ms`;
    }

    const microseconds = seconds * 1_000_000;
    if (Math.abs(microseconds) >= 1) {
      return `${microseconds.toFixed(2)} us`;
    }

    return `${(seconds * 1_000_000_000).toFixed(2)} ns`;
  }

  private frameColor(value: number, inputUnit: TimeUnit = "ms"): string {
    const ms = value * secondsPerUnit[inputUnit] * 1_000; // convert to ms

    if (ms < FRAME_MS_GREEN) return COLOR_GREEN;
    if (ms < FRAME_MS_YELLOW) return COLOR_YELLOW;
    return COLOR_RED;
  }

  private truncateStr(label: string, maxLength: number): string {
    if (label.length <= maxLength) return label;

    return label.slice(0, maxLength - 1) + "...";
  }
}
