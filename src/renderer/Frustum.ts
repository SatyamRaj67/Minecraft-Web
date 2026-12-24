import type { Mat4 } from "wgpu-matrix";

// === Visualization ===

// NDC corners: 0..3 = Near plane (z = 0), 4..7 = Far plane (z = 1)
const NDC_CORNERS: readonly [number, number, number][] = [
  [-1, -1, 0],
  [1, -1, 0],
  [1, 1, 0],
  [-1, 1, 0],
  [-1, -1, 1],
  [1, -1, 1],
  [1, 1, 1],
  [-1, 1, 1],
];

// 12 edges (24 indices) for "line-list" topology
export const FRUSTUM_EDGE_INDICES = new Uint32Array([
  0,
  1,
  1,
  2,
  2,
  3,
  3,
  0, // Near rectangle
  4,
  5,
  5,
  6,
  6,
  7,
  7,
  4, // Far rectangle
  0,
  4,
  1,
  5,
  2,
  6,
  3,
  7, // 4 corner rays
]);

export class Frustum {
  // 6 planes * 4 floats per plane = 24 floats
  private readonly planes = new Float32Array(24);

  setFromViewProj(m: Mat4): this {
    // Left:   Row3 + Row0
    this.setPlane(
      0,
      m[3]! + m[0]!,
      m[7]! + m[4]!,
      m[11]! + m[8]!,
      m[15]! + m[12]!,
    );
    // Right:  Row3 - Row0
    this.setPlane(
      4,
      m[3]! - m[0]!,
      m[7]! - m[4]!,
      m[11]! - m[8]!,
      m[15]! - m[12]!,
    );
    // Bottom: Row3 + Row1
    this.setPlane(
      8,
      m[3]! + m[1]!,
      m[7]! + m[5]!,
      m[11]! + m[9]!,
      m[15]! + m[13]!,
    );
    // Top:    Row3 - Row1
    this.setPlane(
      12,
      m[3]! - m[1]!,
      m[7]! - m[5]!,
      m[11]! - m[9]!,
      m[15]! - m[13]!,
    );
    // Near:   Row2 (WebGPU z in [0, w])
    this.setPlane(16, m[2]!, m[6]!, m[10]!, m[14]!);
    // Far:    Row3 - Row2
    this.setPlane(
      20,
      m[3]! - m[2]!,
      m[7]! - m[6]!,
      m[11]! - m[10]!,
      m[15]! - m[14]!,
    );

    return this;
  }

  intersectsAABB(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): boolean {
    const p = this.planes;

    for (let i = 0; i < 24; i += 4) {
      const a = p[i]!;
      const b = p[i + 1]!;
      const c = p[i + 2]!;
      const d = p[i + 3]!;

      const px = a < 0 ? minX : maxX;
      const py = b < 0 ? minY : maxY;
      const pz = c < 0 ? minZ : maxZ;

      if (a * px + b * py + c * pz + d < 0) {
        return false;
      }
    }

    return true;
  }

  //   === Private Helper ===
  private setPlane(
    offset: number,
    a: number,
    b: number,
    c: number,
    d: number,
  ): void {
    const invLen = 1 / Math.hypot(a, b, c);
    this.planes[offset] = a * invLen;
    this.planes[offset + 1] = b * invLen;
    this.planes[offset + 2] = c * invLen;
    this.planes[offset + 3] = d * invLen;
  }

  // === Debugging / Visualization ===
  extractCorners(invViewProj: Mat4, out = new Float32Array(24)): Float32Array {
    for (let i = 0; i < 8; i++) {
      const [nx, ny, nz] = NDC_CORNERS[i]!;
      const wx =
        invViewProj[0]! * nx +
        invViewProj[4]! * ny +
        invViewProj[8]! * nz +
        invViewProj[12]!;
      const wy =
        invViewProj[1]! * nx +
        invViewProj[5]! * ny +
        invViewProj[9]! * nz +
        invViewProj[13]!;
      const wz =
        invViewProj[2]! * nx +
        invViewProj[6]! * ny +
        invViewProj[10]! * nz +
        invViewProj[14]!;
      const ww =
        invViewProj[3]! * nx +
        invViewProj[7]! * ny +
        invViewProj[11]! * nz +
        invViewProj[15]!;
      const invW = 1 / ww;

      out[i * 3 + 0] = wx * invW;
      out[i * 3 + 1] = wy * invW;
      out[i * 3 + 2] = wz * invW;
    }
    return out;
  }
}
