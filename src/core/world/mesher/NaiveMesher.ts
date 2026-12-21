import { Logger } from "../../../debug/Logger";
import { CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z, FLOATS_PER_VERTEX } from "../../../gpu/gpuLimits";
import { Block, type Chunk } from "../Chunk";

type Vec3 = readonly [number, number, number];
type Vec2 = readonly [number, number];

export type FaceId = (typeof Face)[keyof typeof Face];
export const Face = {
  Front: 0, // +Z
  Up: 1, // +Y
  Left: 2, // -X
  Right: 3, // +X
  Bottom: 4, // -Y
  Back: 5, // -Z
} as const;

const FACE_NORMALS: Record<FaceId, Vec3> = {
  [Face.Front]: [0, 0, 1],
  [Face.Up]: [0, 1, 0],
  [Face.Left]: [-1, 0, 0],
  [Face.Right]: [1, 0, 0],
  [Face.Bottom]: [0, -1, 0],
  [Face.Back]: [0, 0, -1],
};

export interface MeshData {
  vertices: ArrayBuffer;
  indices: Uint16Array;
  wireframeIndices: Uint16Array;
}

const UVS: readonly Vec2[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

/**
 * Packs the face, ambient occlusion, and texture ID into a single number.
 * @param face The face ID.
 * @param ao The ambient occlusion value.
 * @param textureId The texture ID.
 * @returns The packed vertex data.
 */
function packVertex(face: FaceId, ao: number = 3): number {
  const faceBits = face & 0x7;
  const aoBits = ao & 0x3;

  return faceBits | (aoBits << 3);
}

function vertexAO(side1: boolean, side2: boolean, corner: boolean): number {
  if (side1 && side2) return 0;
  return 3 - (Number(side1) + Number(side2) + Number(corner));
}

function computeQuadAO(
  world: Chunk,
  x: number,
  y: number,
  z: number,
  face: FaceId,
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
): [number, number, number, number] {
  const [nx, ny, nz] = FACE_NORMALS[face];

  // Neighbor slice
  const bx = x + nx;
  const by = y + ny;
  const bz = z + nz;

  const ao: [number, number, number, number] = [3, 3, 3, 3];

  for (let i = 0; i < 4; i++) {
    const [cx, cy, cz] = corners[i]!;
    let side1: boolean;
    let side2: boolean;
    let corner: boolean;

    if (nx !== 0) {
      // Left / Right faces: check Y and Z neighbors
      const dy = cy === y ? -1 : 1;
      const dz = cz === z ? -1 : 1;
      side1 = world.hasBlock(bx, by + dy, bz);
      side2 = world.hasBlock(bx, by, bz + dz);
      corner = world.hasBlock(bx, by + dy, bz + dz);
    } else if (ny !== 0) {
      // Up / Bottom faces: check X and Z neighbors
      const dx = cx === x ? -1 : 1;
      const dz = cz === z ? -1 : 1;
      side1 = world.hasBlock(bx + dx, by, bz);
      side2 = world.hasBlock(bx, by, bz + dz);
      corner = world.hasBlock(bx + dx, by, bz + dz);
    } else if (nz !== 0) {
      // Front / Back faces: check X and Y neighbors
      const dx = cx === x ? -1 : 1;
      const dy = cy === y ? -1 : 1;
      side1 = world.hasBlock(bx + dx, by, bz);
      side2 = world.hasBlock(bx, by + dy, bz);
      corner = world.hasBlock(bx + dx, by + dy, bz);
    } else {
      // This can theoretically never trigger.. THIS SHOULD NOT TRIGGER
      Logger.fatal("Invalid face normal: " + nx + ", " + ny + ", " + nz);
    }

    ao[i] = vertexAO(side1, side2, corner);
  }

  return ao;
}

function addQuad(
  vertices: number[],
  indices: number[],
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  face: FaceId,
  ao: readonly [number, number, number, number] = [3, 3, 3, 3],
): void {
  const firstVertex = vertices.length / FLOATS_PER_VERTEX;

  for (let i = 0; i < 4; i++) {
    const [x, y, z] = corners[i]!;
    const [u, v] = UVS[i]!;
    const packed = packVertex(face, ao[i]!);
    vertices.push(x, y, z, u, v, packed);
  }

  // Determine the diagonal split based on AO values
  if (ao[0] + ao[2] < ao[1] + ao[3]) {
    // Flipped Diagonal (1 -> 3)
    indices.push(
      firstVertex + 1,
      firstVertex + 2,
      firstVertex + 3,
      firstVertex + 1,
      firstVertex + 3,
      firstVertex,
    );
  } else {
    // Standard Diagonal (0 -> 2)
    indices.push(
      firstVertex,
      firstVertex + 1,
      firstVertex + 2,
      firstVertex,
      firstVertex + 2,
      firstVertex + 3,
    );
  }
}

function createMeshData(vertices: number[], indices: number[]): MeshData {
  const vertexCount = vertices.length / FLOATS_PER_VERTEX;
  const buffer = new ArrayBuffer(
    vertexCount * FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT,
  );
  const f32 = new Float32Array(buffer);
  const u32 = new Uint32Array(buffer);

  for (let v = 0; v < vertexCount; v++) {
    const base = v * FLOATS_PER_VERTEX;
    f32[base + 0] = vertices[base + 0]!;
    f32[base + 1] = vertices[base + 1]!;
    f32[base + 2] = vertices[base + 2]!;
    f32[base + 3] = vertices[base + 3]!;
    f32[base + 4] = vertices[base + 4]!;
    u32[base + 5] = vertices[base + 5]!;
  }

  const wireframeIndices: number[] = [];
  for (let i = 0; i < indices.length; i += 6) {
    const a = indices[i]!;
    const b = indices[i + 1]!;
    const c = indices[i + 2]!;
    const d = indices[i + 5]!;

    wireframeIndices.push(a, b, b, c, c, d, d, a, a, c);
  }

  const wireframeIndexArray = new Uint16Array(wireframeIndices);
  return {
    vertices: buffer,
    indices: new Uint16Array(indices),
    wireframeIndices: wireframeIndexArray,
  };
}

/**
 * Takes coordinates in [x0, y0, z0, x1, y1, z1, ...] format.
 * Generates all six faces for every coordinate, without hiding shared faces.
 */
export function mesh(world: Chunk): MeshData {
  const vertices: number[] = [];
  const indices: number[] = [];

  // Walk in Y -> Z -> X order to match (y << 8) | (z << 4) | x indexing layout
  for (let y = 0; y < CHUNK_SIZE_Y; y++) {
    for (let z = 0; z < CHUNK_SIZE_Z; z++) {
      for (let x = 0; x < CHUNK_SIZE_X; x++) {
        if (world.getBlock(x, y, z) === Block.Air) continue;

        // Front (+Z)
        if (!world.hasBlock(x, y, z + 1)) {
          const corners: readonly [Vec3, Vec3, Vec3, Vec3] = [
            [x, y, z + 1],
            [x + 1, y, z + 1],
            [x + 1, y + 1, z + 1],
            [x, y + 1, z + 1],
          ];

          const ao = computeQuadAO(world, x, y, z, Face.Front, corners);
          addQuad(vertices, indices, corners, Face.Front, ao);
        }

        // Up (+Y)
        if (!world.hasBlock(x, y + 1, z)) {
          const corners: readonly [Vec3, Vec3, Vec3, Vec3] = [
            [x, y + 1, z],
            [x, y + 1, z + 1],
            [x + 1, y + 1, z + 1],
            [x + 1, y + 1, z],
          ];

          const ao = computeQuadAO(world, x, y, z, Face.Up, corners);
          addQuad(vertices, indices, corners, Face.Up, ao);
        }

        // Left (-X)
        if (!world.hasBlock(x - 1, y, z)) {
          const corners: readonly [Vec3, Vec3, Vec3, Vec3] = [
            [x, y, z],
            [x, y, z + 1],
            [x, y + 1, z + 1],
            [x, y + 1, z],
          ];

          const ao = computeQuadAO(world, x, y, z, Face.Left, corners);
          addQuad(vertices, indices, corners, Face.Left, ao);
        }

        // Right (+X)
        if (!world.hasBlock(x + 1, y, z)) {
          const corners: readonly [Vec3, Vec3, Vec3, Vec3] = [
            [x + 1, y, z],
            [x + 1, y + 1, z],
            [x + 1, y + 1, z + 1],
            [x + 1, y, z + 1],
          ];
          addQuad(
            vertices,
            indices,
            corners,
            Face.Right,
            computeQuadAO(world, x, y, z, Face.Right, corners),
          );
        }

        // Bottom (-Y)
        if (!world.hasBlock(x, y - 1, z)) {
          const corners: readonly [Vec3, Vec3, Vec3, Vec3] = [
            [x, y, z],
            [x + 1, y, z],
            [x + 1, y, z + 1],
            [x, y, z + 1],
          ];
          addQuad(
            vertices,
            indices,
            corners,
            Face.Bottom,
            computeQuadAO(world, x, y, z, Face.Bottom, corners),
          );
        }

        // Back (-Z)
        if (!world.hasBlock(x, y, z - 1)) {
          const corners: readonly [Vec3, Vec3, Vec3, Vec3] = [
            [x, y, z],
            [x, y + 1, z],
            [x + 1, y + 1, z],
            [x + 1, y, z],
          ];
          addQuad(
            vertices,
            indices,
            corners,
            Face.Back,
            computeQuadAO(world, x, y, z, Face.Back, corners),
          );
        }
      }
    }
  }

  return createMeshData(vertices, indices);
}
