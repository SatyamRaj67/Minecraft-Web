import { assert } from "../debug/Assert";
import { GPUContext } from "../gpu/gpuContext";

export interface PassTiming {
  name: string;
  durationNs: number;
}

export interface TimestampReadback {
  buffer: GPUBuffer;
  byteLength: number;
  passes: TimedPass[];
}

interface TimedPass {
  name: string;
  beginningIndex: number;
  endIndex: number;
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

  async readResults(readback: TimestampReadback): Promise<PassTiming[]> {
    let isMapped = false;

    try {
      await readback.buffer.mapAsync(GPUMapMode.READ);
      isMapped = true;

      const times = new BigUint64Array(readback.buffer.getMappedRange());

      return readback.passes.map((pass) => {
        return {
          name: pass.name,
          durationNs: Number(
            times[pass.endIndex]! - times[pass.beginningIndex]!,
          ),
        };
      });
    } finally {
      this.inFlightCount--;
      if (isMapped) {
        readback.buffer.unmap();
        this.readbackBuffers.push(readback.buffer);
      } else {
        readback.buffer.destroy();
      }
    }
  }

  destroy(): void {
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

    this.passes.push({ name: label, beginningIndex, endIndex });

    return {
      querySet: this.querySet!,
      beginningOfPassWriteIndex: beginningIndex,
      endOfPassWriteIndex: endIndex,
    };
  }
}
