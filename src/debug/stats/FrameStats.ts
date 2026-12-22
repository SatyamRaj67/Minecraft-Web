const EMA_ALPHA = 0.1; // Weight for new samples; lower = better
const HEAP_SAMPLE_INTERVAL = 5000; // ms between JS heap samples

type MetricName = string;
enum MetricKey {
  FRAME_DELTA_MS = "frameDeltaMs",
  CPU_FRAME_MS = "cpuFrameMs",
  GPU_FRAME_NS = "gpuFrameNs",
  DRAW_CALLS = "drawCalls",
  TRIANGLES = "triangles",
  CHUNK_GEN_MS = "chunkGenMs",
  CHUNK_DRAWS = "chunkDraws",
  CULLED_CHUNKS = "culledChunks",
  ACTIVE_CHUNKS = "activeChunks",
  VRAM_BYTES = "vramBytes",
  JS_HEAP_BYTES = "jsHeapBytes",
  GC_PAUSES = "gcPauses",
  SHADOW_DRAWS = "shadowDrawCalls",
  TEXTURE_BINDS = "textureBinds",
}

type PerformanceWithMemory = Performance & {
  measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
  memory?: { usedJSHeapSize: number };
};

export interface FrameSnapshot {
  frameNumber: number;
  wallClock: number; // performance.now() at endFrame
  raw: Readonly<Record<MetricName, number>>;
  smooth: Readonly<Record<MetricName, number>>;
  gpuPasses: readonly GpuPassStats[];
}

export interface GpuPassStats {
  label: string;
  rawDurationNs: number;
  smoothDurationNs: number;
}

export class FrameStats {
  static frameNumber: number = 0;

  private static frameStart = 0;
  private static current: Record<MetricName, number> = {}; // In-progress frame metrics
  private static completed: Record<MetricName, number> = {}; // Last finished frame metrics
  private static smooth: Record<MetricName, number> = {};

  // === GPU TIMING ===
  private static gpuPassOrder: string[] = [];
  private static gpuPassRaw = new Map<string, number>();
  private static gpuPassSmooth = new Map<string, number>();

  // === JS HEAP Sampling ===
  private static lastHeapSampleMs = -Infinity;
  private static heapSampleInFlight = false;
  private static uaMemorySupported = true;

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
    const now = performance.now();
    this.set(MetricKey.CPU_FRAME_MS, now - this.frameStart);

    for (const key of this.COUNTERS) {
      const total = this.current[key] ?? 0;
      this.completed[key] = total;
      this.updateSmooth(key, total);
    }

    this.sampleJSHeap(now);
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

  static setGpuPassTimings(
    passes: ReadonlyArray<{ label: string; durationNs: number }>,
  ): void {
    const activeLabels = new Set<string>();
    this.gpuPassOrder = [];

    for (const pass of passes) {
      activeLabels.add(pass.label);
      this.gpuPassOrder.push(pass.label);
      this.gpuPassRaw.set(pass.label, pass.durationNs);

      const prev = this.gpuPassSmooth.get(pass.label);
      const smooth =
        (prev === undefined ? pass.durationNs : prev) * (1 - EMA_ALPHA) +
        pass.durationNs * EMA_ALPHA;
      this.gpuPassSmooth.set(pass.label, smooth);
    }

    for (const label of this.gpuPassSmooth.keys()) {
      if (!activeLabels.has(label)) {
        this.gpuPassSmooth.delete(label);
        this.gpuPassRaw.delete(label);
      }
    }
  }

  /** Gets the current value of a metric */
  static get(key: MetricName): number {
    return this.current[key] ?? 0;
  }

  /** Gets the smoothed value of a metric */
  static getSmooth(key: MetricName): number {
    return this.smooth[key] ?? 0;
  }

  /** Gets a snapshot of the current frame's metrics */
  static snapshot(): FrameSnapshot {
    const gpuPasses: GpuPassStats[] = this.gpuPassOrder.map((label) => {
      return {
        label,
        rawDurationNs: this.gpuPassRaw.get(label) ?? 0,
        smoothDurationNs: this.gpuPassSmooth.get(label) ?? 0,
      };
    });

    return {
      frameNumber: this.frameNumber,
      wallClock: performance.now(),
      raw: { ...this.completed },
      smooth: { ...this.smooth },
      gpuPasses,
    };
  }

  private static updateSmooth(key: MetricName, sample: number): void {
    const prev = this.smooth[key];
    this.smooth[key] =
      (prev === undefined ? sample : prev) * (1 - EMA_ALPHA) +
      sample * EMA_ALPHA;
  }

  private static sampleJSHeap(now: number): void {
    if (this.heapSampleInFlight) return;
    if (now - this.lastHeapSampleMs < HEAP_SAMPLE_INTERVAL) return;

    this.lastHeapSampleMs = now;
    const perf = performance as PerformanceWithMemory;

    if (
      this.uaMemorySupported &&
      globalThis.crossOriginIsolated &&
      typeof perf.measureUserAgentSpecificMemory === "function"
    ) {
      this.heapSampleInFlight = true;

      perf
        .measureUserAgentSpecificMemory()
        .then((result) => {
          this.setGauge(MetricKey.JS_HEAP_BYTES, result.bytes);
        })
        .catch(() => {
          this.uaMemorySupported = false;
        })
        .finally(() => {
          this.heapSampleInFlight = false;
        });
      return;
    }

    if (perf.memory) {
      this.setGauge(MetricKey.JS_HEAP_BYTES, perf.memory.usedJSHeapSize);
    }
  }
}
