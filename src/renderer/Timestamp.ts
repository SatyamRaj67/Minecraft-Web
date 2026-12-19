import { assert } from "../debug/Assert";
import { GPUContext } from "../gpu/gpuContext";

export interface TimestampReadback {
  buffer: GPUBuffer;
  byteLength: number;
  passes: TimedPass[];
}

interface TimedPass {
  label: string;
  beginningIndex: number;
  endIndex: number;
}

export interface PassTiming {
  label: string;
  startNs: bigint;
  endNs: bigint;
  durationNs: number;
}

export interface FrameTimingResult {
  passes: PassTiming[];
  /** Sum of individual pass durations */
  totalPassNs: number;
  /** Wall-clock span from first pass start to last pass end */
  totalFrameNs: number;
}

export default class Timestamp {
  private static readonly MAX_PASSES_PER_FRAME = 16;

  private device: GPUDevice;
  private hasTimestampQuery: boolean = false;
  private querySet?: GPUQuerySet;
  private resolveBuffer?: GPUBuffer;

  private inFlightCount: number = 0;

  private readonly readbackBuffers: GPUBuffer[] = [];
  private passes: TimedPass[] = [];
  private frameOpen: boolean = false;
  private overflowLogged: boolean = false;

  private destroyed: boolean = false;

  constructor(device: GPUDevice) {
    this.device = device;
    this.hasTimestampQuery = GPUContext.hasTimestampQuery;

    if (!this.hasTimestampQuery) return;

    const queryCount = Timestamp.MAX_PASSES_PER_FRAME * 2; // Start and End

    this.querySet = device.createQuerySet({
      label: "Frame Pass Timestamps",
      type: "timestamp",
      count: queryCount,
    });
    this.resolveBuffer = device.createBuffer({
      label: "Frame Pass Timestamp Resolve Buffer",
      size: queryCount * 8,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
  }

  beginFrame(): void {
    assert(
      !this.frameOpen,
      "Timestamp: beginFrame called while frame is already open",
    );

    this.passes = [];
    this.overflowLogged = false;
    this.frameOpen = true;
  }

  beginRenderPass(
    encoder: GPUCommandEncoder,
    descriptor: GPURenderPassDescriptor,
    label?: string,
  ): GPURenderPassEncoder {
    if (!this.hasTimestampQuery || !this.querySet) {
      return encoder.beginRenderPass(descriptor);
    }

    const timestampWrites = this.allocateTimestampWrites(
      label ?? descriptor.label ?? "Unnamed Render Pass",
    );

    return encoder.beginRenderPass(
      timestampWrites ? { ...descriptor, timestampWrites } : descriptor,
    );
  }

  beginComputePass(
    encoder: GPUCommandEncoder,
    descriptor: GPUComputePassDescriptor,
    label?: string,
  ): GPUComputePassEncoder {
    if (!this.hasTimestampQuery || !this.querySet) {
      return encoder.beginComputePass(descriptor);
    }

    const timestampWrites = this.allocateTimestampWrites(
      label ?? descriptor.label ?? "Unnamed Compute Pass",
    );

    return encoder.beginComputePass(
      timestampWrites ? { ...descriptor, timestampWrites } : descriptor,
    );
  }

  endFrame(encoder: GPUCommandEncoder): TimestampReadback | null {
    assert(this.frameOpen, "Timestamp: endFrame called before beginFrame");
    this.frameOpen = false;

    if (
      !this.hasTimestampQuery ||
      !this.querySet ||
      !this.resolveBuffer ||
      this.destroyed ||
      this.passes.length === 0
    ) {
      return null;
    }

    const queryCount = this.passes.length * 2;
    const byteLength = queryCount * 8;

    const readbackBuffer =
      this.readbackBuffers.pop() ??
      this.device.createBuffer({
        label: "Frame Pass Timestamp Readback Buffer",
        size: this.resolveBuffer.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });

    encoder.resolveQuerySet(
      this.querySet,
      0,
      queryCount,
      this.resolveBuffer,
      0,
    );
    encoder.copyBufferToBuffer(
      this.resolveBuffer,
      0,
      readbackBuffer,
      0,
      byteLength,
    );

    this.inFlightCount++;

    return {
      buffer: readbackBuffer,
      byteLength,
      passes: this.passes,
    };
  }

  async readResults(readback: TimestampReadback): Promise<FrameTimingResult> {
    let isMapped = false;

    try {
      await readback.buffer.mapAsync(GPUMapMode.READ);
      isMapped = true;

      const times = new BigUint64Array(readback.buffer.getMappedRange());

      const results: PassTiming[] = [];
      let totalPassNs = 0;
      let minStart = times[readback.passes[0]!.beginningIndex]!;
      let maxEnd = times[readback.passes[0]!.endIndex]!;

      for (const pass of readback.passes) {
        const startNs = times[pass.beginningIndex]!;
        const endNs = times[pass.endIndex]!;
        const durationNs = endNs >= startNs ? Number(endNs - startNs) : 0;

        totalPassNs += durationNs;
        if (startNs < minStart) minStart = startNs;
        if (endNs > maxEnd) maxEnd = endNs;

        results.push({ label: pass.label, startNs, endNs, durationNs });
      }

      return {
        passes: results,
        totalPassNs,
        totalFrameNs: maxEnd >= minStart ? Number(maxEnd - minStart) : 0,
      };
    } finally {
      this.inFlightCount--;

      if (this.destroyed) {
        if (isMapped) readback.buffer.unmap();
        readback.buffer.destroy();
      } else if (isMapped) {
        readback.buffer.unmap();
        this.readbackBuffers.push(readback.buffer);
      } else {
        readback.buffer.destroy();
      }
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.querySet?.destroy();
    this.resolveBuffer?.destroy();

    for (const buffer of this.readbackBuffers) {
      buffer.destroy();
    }
    this.readbackBuffers.length = 0;
  }

  get inFlight(): number {
    return this.inFlightCount;
  }

  private allocateTimestampWrites(
    label: string,
  ): GPURenderPassTimestampWrites | undefined {
    assert(
      this.frameOpen,
      "Timestamp: allocateTimestampWrites called outside of a frame",
    );

    if (!this.hasTimestampQuery || !this.querySet || this.destroyed) {
      return undefined;
    }

    const passIndex = this.passes.length;

    if (passIndex >= Timestamp.MAX_PASSES_PER_FRAME) {
      if (!this.overflowLogged) {
        console.warn(
          `Timestamp: more than ${Timestamp.MAX_PASSES_PER_FRAME} timed passes this frame; remaining passes will not be timed`,
        );
        this.overflowLogged = true;
      }

      return undefined;
    }

    const beginningIndex = passIndex * 2;
    const endIndex = beginningIndex + 1;

    this.passes.push({ label, beginningIndex, endIndex });

    return {
      querySet: this.querySet!,
      beginningOfPassWriteIndex: beginningIndex,
      endOfPassWriteIndex: endIndex,
    };
  }
}
