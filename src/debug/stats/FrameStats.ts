const EMA_ALPHA = 0.1; // Weight for new samples; lower = better

enum MetricKey {
  FRAME_DELTA_MS = "frameDeltaMs",
  CPU_FRAME_MS = "cpuFrameMs",
  GPU_FRAME_NS = "gpuFrameNs",
  DRAW_CALLS = "drawCalls",
  TRIANGLES = "triangles",
  CHUNK_DRAWS = "chunkDraws",
  CULLED_CHUNKS = "culledChunks",
  ACTIVE_CHUNKS = "activeChunks",
  VRAM_BYTES = "vramBytes",
  JS_HEAP_BYTES = "jsHeapBytes",
  GC_PAUSES = "gcPauses",
  SHADOW_DRAWS = "shadowDrawCalls",
  TEXTURE_BINDS = "textureBinds",
}

type MetricName = string;

export interface FrameSnapshot {
  frameNumber: number;
  wallClock: number; // performance.now() at endFrame
  raw: Readonly<Record<MetricName, number>>;
  smooth: Readonly<Record<MetricName, number>>;
}

export class FrameStats {
  static frameNumber: number = 0;

  private static frameStart = 0;
  private static current: Record<MetricName, number> = {}; // In-progress frame metrics
  private static completed: Record<MetricName, number> = {}; // Last finished frame metrics
  private static smooth: Record<MetricName, number> = {};

  private static readonly COUNTERS: readonly MetricName[] = [
    MetricKey.DRAW_CALLS,
    MetricKey.TRIANGLES,
    MetricKey.CHUNK_DRAWS,
    MetricKey.CULLED_CHUNKS,
    MetricKey.SHADOW_DRAWS,
    MetricKey.TEXTURE_BINDS,
    MetricKey.GC_PAUSES,
  ];
  static readonly KEY = MetricKey;

  static beginFrame(): void {
    const now = performance.now();

    if (this.frameStart > 0) {
      const deltaMs = now - this.frameStart;

      // Clamp deltaMs during huge spikes
      if (deltaMs > 0 && deltaMs < 1000) {
        this.set(MetricKey.FRAME_DELTA_MS, deltaMs);
      }
    }

    this.frameNumber++;
    this.frameStart = now;

    for (const key of this.COUNTERS) {
      this.current[key] = 0;
    }
  }

  static endFrame(): void {
    const cpuMs = performance.now() - this.frameStart;
    this.set(MetricKey.CPU_FRAME_MS, cpuMs);

    for (const key of this.COUNTERS) {
      const total = this.current[key] ?? 0;
      this.completed[key] = total;
      this.updateSmooth(key, total);
    }

    // Sample JS heap (async API — best effort)
    if ("measureUserAgentSpecificMemory" in performance) {
      (
        performance as unknown as {
          measureUserAgentSpecificMemory(): Promise<{ bytes: number }>;
        }
      )
        .measureUserAgentSpecificMemory()
        .then((r) => this.setGauge(MetricKey.JS_HEAP_BYTES, r.bytes))
        .catch(() => {
          /* not available in this context */
        });
    }
  }

  /** Increments a per-frame counter (draw calls, triangles, etc.) */
  static increment(key: MetricName, amount: number = 1): void {
    this.current[key] = (this.current[key] ?? 0) + amount;
  }

  /** Sets an instantaneous value (replaces previous). Also smoothed */
  static set(key: MetricName, value: number): void {
    this.current[key] = value;
    this.completed[key] = value;
    this.updateSmooth(key, value);
  }

  /** Set a gauge value WITHOUT resetting it each frame (memory sizes, etc.) */
  static setGauge(key: MetricName, value: number): void {
    this.current[key] = value;
    this.completed[key] = value;
    this.smooth[key] = value;
  }

  static get(key: MetricName): number {
    return this.current[key] ?? 0;
  }

  static getSmooth(key: MetricName): number {
    return this.smooth[key] ?? 0;
  }

  static snapshot(): FrameSnapshot {
    return {
      frameNumber: this.frameNumber,
      wallClock: performance.now(),
      raw: { ...this.completed },
      smooth: { ...this.smooth },
    };
  }

  private static updateSmooth(key: MetricName, sample: number): void {
    const prev = this.smooth[key];
    this.smooth[key] = (prev === undefined ? sample : prev) * (1 - EMA_ALPHA) + sample * EMA_ALPHA;
  }
}
