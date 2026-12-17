// ! This class will soon be converted into Chunk

export class World {
  // === Chunk Related Data ===
  private readonly chunkL = 36;
  private blockCoords: Int16Array;
  private blockSet = new Set<string>();

  private device: GPUDevice;

  // === Debug Handles ===
  private startTimestamp: number;
  private chunkGenTime: number = 0;

  constructor(device: GPUDevice) {
    this.device = device;

    this.startTimestamp = performance.now();
    this.blockCoords = this.generateFlatWorld(-1, 0);
    this.chunkGenTime = performance.now() - this.startTimestamp;

    for (let i = 0; i < this.blockCoords.length; i += 3) {
      this.blockSet.add(
        this.key(
          this.blockCoords[i]!,
          this.blockCoords[i + 1]!,
          this.blockCoords[i + 2]!,
        ),
      );
    }
  }

  getBlockCoords(): Int16Array {
    return this.blockCoords;
  }

  hasBlock(x: number, y: number, z: number): boolean {
    return this.blockSet.has(this.key(x, y, z));
  }

  // === Debug ===
  worldSnapshot() {
    return {
      chunkGenTime: this.chunkGenTime,
    };
  }

  // === Private Helper ===
  private key(x: number, y: number, z: number): string {
    return `${x}, ${y}, ${z}`;
  }

  private generateFlatWorld(hStart: number, hEnd: number = 2): Int16Array {
    const totalBlocks = this.chunkL * (hEnd - hStart) * this.chunkL * 4;
    const coords = new Int16Array(totalBlocks * 3);

    let offset = 0;
    for (let x = -this.chunkL; x < this.chunkL; x++) {
      for (let y = hStart; y < hEnd; y++) {
        for (let z = -this.chunkL; z < this.chunkL; z++) {
          coords[offset++] = x;
          coords[offset++] = y;
          coords[offset++] = z;
        }
      }
    }

    return coords;
  }

  private generateCuboid(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
  ): Int16Array {
    const totalBlocks = (x2 - x1) * (y2 - y1) * (z2 - z1);
    const coords = new Int16Array(totalBlocks * 3);

    let offset = 0;
    for (let x = x1; x < x2; x++) {
      for (let y = y1; y < y2; y++) {
        for (let z = z1; z < z2; z++) {
          coords[offset++] = x;
          coords[offset++] = y;
          coords[offset++] = z;
        }
      }
    }
    return coords;
  }
}
