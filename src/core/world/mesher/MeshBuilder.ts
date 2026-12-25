import { FLOATS_PER_VERTEX } from "../../../gpu/gpuLimits";
import type { BlockSampler, MeshData } from "./Mesher";

export type Axis = 0 | 1 | 2; // 0 = X, 1 = Y, 2 = Z

export type FaceId = (typeof Face)[keyof typeof Face];
export const Face = {
  Front: 0, // +Z
  Up: 1, // +Y
  Left: 2, // -X
  Right: 3, // +X
  Bottom: 4, // -Y
  Back: 5, // -Z
} as const;

export interface FaceSpec {
  readonly face: FaceId;
  readonly dAxis: Axis;
  readonly uAxis: Axis;
  readonly vAxis: Axis;
  readonly normalDir: 1 | -1;
  readonly planeShift: 0 | 1;
  readonly normal: readonly [number, number, number];
  readonly uVec: readonly [number, number, number];
  readonly vVec: readonly [number, number, number];
  /** True when cross(uVec, vVec) points opposite to `normal` (reverses corners to keep CCW). */
  readonly flipWinding: boolean;
}

export const FACE_SPECS: readonly FaceSpec[] = [
  // Front (+Z): X × Y = +Z (CCW)
  {
    face: Face.Front,
    dAxis: 2,
    uAxis: 0,
    vAxis: 1,
    normalDir: 1,
    planeShift: 1,
    normal: [0, 0, 1],
    uVec: [1, 0, 0],
    vVec: [0, 1, 0],
    flipWinding: false,
  },
  // Back (-Z): X × Y = +Z != -Z (flip)
  {
    face: Face.Back,
    dAxis: 2,
    uAxis: 0,
    vAxis: 1,
    normalDir: -1,
    planeShift: 0,
    normal: [0, 0, -1],
    uVec: [1, 0, 0],
    vVec: [0, 1, 0],
    flipWinding: true,
  },
  // Right (+X): Z × Y = -X != +X (flip)
  {
    face: Face.Right,
    dAxis: 0,
    uAxis: 2,
    vAxis: 1,
    normalDir: 1,
    planeShift: 1,
    normal: [1, 0, 0],
    uVec: [0, 0, 1],
    vVec: [0, 1, 0],
    flipWinding: true,
  },
  // Left (-X): Z × Y = -X (CCW)
  {
    face: Face.Left,
    dAxis: 0,
    uAxis: 2,
    vAxis: 1,
    normalDir: -1,
    planeShift: 0,
    normal: [-1, 0, 0],
    uVec: [0, 0, 1],
    vVec: [0, 1, 0],
    flipWinding: false,
  },
  // Up (+Y): X × Z = -Y != +Y (flip)
  {
    face: Face.Up,
    dAxis: 1,
    uAxis: 0,
    vAxis: 2,
    normalDir: 1,
    planeShift: 1,
    normal: [0, 1, 0],
    uVec: [1, 0, 0],
    vVec: [0, 0, 1],
    flipWinding: true,
  },
  // Bottom (-Y): X × Z = -Y (CCW)
  {
    face: Face.Bottom,
    dAxis: 1,
    uAxis: 0,
    vAxis: 2,
    normalDir: -1,
    planeShift: 0,
    normal: [0, -1, 0],
    uVec: [1, 0, 0],
    vVec: [0, 0, 1],
    flipWinding: false,
  },
];

// === Packing & AO Helpers ===

export function emptyMeshData(): MeshData {
  return {
    vertices: new ArrayBuffer(0),
    indices: new Uint32Array(0),
    wireframeIndices: new Uint32Array(0),
  };
}

export function packVertex(face: FaceId, ao = 3, textureId = 0): number {
  return (face & 0x7) | ((ao & 0x3) << 3) | ((textureId & 0xfff) << 5);
}

export function packAO(
  ao0: number,
  ao1: number,
  ao2: number,
  ao3: number,
): number {
  return ao0 | (ao1 << 2) | (ao2 << 4) | (ao3 << 6);
}

/**
 * Computes all 4 corner AO values in the neighbor slice `(bx, by, bz)` and
 * packs them into an 8-bit integer (2 bits per corner: ao0..ao3).
 */
export function computePackedAO(
  sampler: BlockSampler,
  bx: number,
  by: number,
  bz: number,
  spec: FaceSpec,
): number {
  const [ux, uy, uz] = spec.uVec;
  const [vx, vy, vz] = spec.vVec;

  const uNeg = sampler.hasBlock(bx - ux, by - uy, bz - uz);
  const uPos = sampler.hasBlock(bx + ux, by + uy, bz + uz);
  const vNeg = sampler.hasBlock(bx - vx, by - vy, bz - vz);
  const vPos = sampler.hasBlock(bx + vx, by + vy, bz + vz);

  const ao0 =
    uNeg && vNeg
      ? 0
      : 3 -
        (Number(uNeg) +
          Number(vNeg) +
          Number(sampler.hasBlock(bx - ux - vx, by - uy - vy, bz - uz - vz)));

  const ao1 =
    uPos && vNeg
      ? 0
      : 3 -
        (Number(uPos) +
          Number(vNeg) +
          Number(sampler.hasBlock(bx + ux - vx, by + uy - vy, bz + uz - vz)));

  const ao2 =
    uPos && vPos
      ? 0
      : 3 -
        (Number(uPos) +
          Number(vPos) +
          Number(sampler.hasBlock(bx + ux + vx, by + uy + vy, bz + uz + vz)));

  const ao3 =
    uNeg && vPos
      ? 0
      : 3 -
        (Number(uNeg) +
          Number(vPos) +
          Number(sampler.hasBlock(bx - ux + vx, by - uy + vy, bz - uz + vz)));

  return packAO(ao0, ao1, ao2, ao3);
}

/** True when AO is invariant along +u (ao0 === ao1 && ao3 === ao2). */
export function canMergeU(packedAO: number): boolean {
  return (
    (packedAO & 0x3) === ((packedAO >>> 2) & 0x3) &&
    ((packedAO >>> 6) & 0x3) === ((packedAO >>> 4) & 0x3)
  );
}

/** True when AO is invariant along +v (ao0 === ao3 && ao1 === ao2). */
export function canMergeV(packedAO: number): boolean {
  return (
    (packedAO & 0x3) === ((packedAO >>> 6) & 0x3) &&
    ((packedAO >>> 2) & 0x3) === ((packedAO >>> 4) & 0x3)
  );
}

// === Reusable Geometry Builder ===

export class MeshBuilder {
  private readonly vertices: number[] = [];
  private readonly indices: number[] = [];
  private readonly pos: [number, number, number] = [0, 0, 0];

  /**
   * Emits a `(w × h)` world-space quad on `spec`'s plane with repeating UVs,
   * automatic CCW winding, and AO-aware diagonal flipping.
   */
  addQuad(
    spec: FaceSpec,
    planeWorldD: number,
    u0: number,
    v0: number,
    w: number,
    h: number,
    packedAO: number,
    textureId: number,
  ): void {
    const firstVertex = this.vertices.length / FLOATS_PER_VERTEX;
    const { face, dAxis, uAxis, vAxis, flipWinding } = spec;

    const ao0 = packedAO & 0x3;
    const ao1 = (packedAO >>> 2) & 0x3;
    const ao2 = (packedAO >>> 4) & 0x3;
    const ao3 = (packedAO >>> 6) & 0x3;

    const vTexTop = vAxis === 1 ? 0 : h;
    const vTexBottom = vAxis === 1 ? h : 0;

    this.pos[dAxis] = planeWorldD;

    if (flipWinding) {
      // Corner order: c0 -> c3 -> c2 -> c1
      this.pushVertex(
        uAxis,
        vAxis,
        u0,
        v0,
        0,
        vTexBottom,
        face,
        ao0,
        textureId,
      );
      this.pushVertex(
        uAxis,
        vAxis,
        u0,
        v0 + h,
        0,
        vTexTop,
        face,
        ao3,
        textureId,
      );
      this.pushVertex(
        uAxis,
        vAxis,
        u0 + w,
        v0 + h,
        w,
        vTexTop,
        face,
        ao2,
        textureId,
      );
      this.pushVertex(
        uAxis,
        vAxis,
        u0 + w,
        v0,
        w,
        vTexBottom,
        face,
        ao1,
        textureId,
      );
    } else {
      // Corner order: c0 -> c1 -> c2 -> c3
      this.pushVertex(
        uAxis,
        vAxis,
        u0,
        v0,
        0,
        vTexBottom,
        face,
        ao0,
        textureId,
      );
      this.pushVertex(
        uAxis,
        vAxis,
        u0 + w,
        v0,
        w,
        vTexBottom,
        face,
        ao1,
        textureId,
      );
      this.pushVertex(
        uAxis,
        vAxis,
        u0 + w,
        v0 + h,
        w,
        vTexTop,
        face,
        ao2,
        textureId,
      );
      this.pushVertex(
        uAxis,
        vAxis,
        u0,
        v0 + h,
        0,
        vTexTop,
        face,
        ao3,
        textureId,
      );
    }

    // Flip quad diagonal when anisotropy favors (1 -> 3)
    if (ao0 + ao2 < ao1 + ao3) {
      this.indices.push(
        firstVertex + 1,
        firstVertex + 2,
        firstVertex + 3,
        firstVertex + 1,
        firstVertex + 3,
        firstVertex,
      );
    } else {
      this.indices.push(
        firstVertex,
        firstVertex + 1,
        firstVertex + 2,
        firstVertex,
        firstVertex + 2,
        firstVertex + 3,
      );
    }
  }

  /** Packs accumulated quads into GPU-ready vertex, index, and wireframe buffers. */
  build(): MeshData {
    const vertexCount = this.vertices.length / FLOATS_PER_VERTEX;
    if (vertexCount === 0) return emptyMeshData();

    const buffer = new ArrayBuffer(
      vertexCount * FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT,
    );
    const f32 = new Float32Array(buffer);
    const u32 = new Uint32Array(buffer);

    for (let v = 0; v < vertexCount; v++) {
      const base = v * FLOATS_PER_VERTEX;
      f32[base + 0] = this.vertices[base + 0]!;
      f32[base + 1] = this.vertices[base + 1]!;
      f32[base + 2] = this.vertices[base + 2]!;
      f32[base + 3] = this.vertices[base + 3]!;
      f32[base + 4] = this.vertices[base + 4]!;
      u32[base + 5] = this.vertices[base + 5]!;
    }

    const indices = new Uint32Array(this.indices);
    const wireframeIndices = new Uint32Array((indices.length / 6) * 10);

    let w = 0;
    for (let i = 0; i < indices.length; i += 6) {
      const a = indices[i]!;
      const b = indices[i + 1]!;
      const c = indices[i + 2]!;
      const d = indices[i + 5]!;

      wireframeIndices[w++] = a;
      wireframeIndices[w++] = b;
      wireframeIndices[w++] = b;
      wireframeIndices[w++] = c;
      wireframeIndices[w++] = c;
      wireframeIndices[w++] = d;
      wireframeIndices[w++] = d;
      wireframeIndices[w++] = a;
      wireframeIndices[w++] = a;
      wireframeIndices[w++] = c;
    }

    return {
      vertices: buffer,
      indices,
      wireframeIndices,
    };
  }

  private pushVertex(
    uAxis: Axis,
    vAxis: Axis,
    uPos: number,
    vPos: number,
    uTex: number,
    vTex: number,
    face: FaceId,
    ao: number,
    textureId: number,
  ): void {
    this.pos[uAxis] = uPos;
    this.pos[vAxis] = vPos;
    this.vertices.push(
      this.pos[0],
      this.pos[1],
      this.pos[2],
      uTex,
      vTex,
      packVertex(face, ao, textureId),
    );
  }
}
