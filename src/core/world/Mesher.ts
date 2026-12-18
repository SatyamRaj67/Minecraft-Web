import { assert } from "../../debug/Assert";
import type { World } from "./World";

type Vec3 = readonly [number, number, number];
type Vec2 = readonly [number, number];

export interface MeshData {
  vertices: Float32Array;
  indices: Uint16Array;
  wireframeIndices: Uint16Array;
}

const UVS: readonly Vec2[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

function addQuad(
  vertices: number[],
  indices: number[],
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
): void {
  const firstVertex = vertices.length / 5;

  for (let i = 0; i < 4; i++) {
    const [x, y, z] = corners[i]!;
    const [u, v] = UVS[i]!;
    vertices.push(x, y, z, u, v);
  }

  indices.push(
    firstVertex,
    firstVertex + 1,
    firstVertex + 2,
    firstVertex,
    firstVertex + 2,
    firstVertex + 3,
  );
}

function createMeshData(vertices: number[], indices: number[]): MeshData {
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
    vertices: new Float32Array(vertices),
    indices: new Uint16Array(indices),
    wireframeIndices: wireframeIndexArray,
  };
}

/**
 * Takes coordinates in [x0, y0, z0, x1, y1, z1, ...] format.
 * Generates all six faces for every coordinate, without hiding shared faces.
 */
export function mesh(world: World): MeshData {
  const coords = world.getBlockCoords();

  assert(
    coords.length % 3 === 0,
    "Coordinates array length must be a multiple of 3.",
  );

  const vertices: number[] = [];
  const indices: number[] = [];

  meshFront(coords, world, vertices, indices);
  meshUp(coords, world, vertices, indices);
  meshLeft(coords, world, vertices, indices);
  meshRight(coords, world, vertices, indices);
  meshBottom(coords, world, vertices, indices);
  meshBack(coords, world, vertices, indices);

  return createMeshData(vertices, indices);
}

/** Generates the front (+Z) face for every block coordinate. */
function meshFront(
  coords: ArrayLike<number>,
  world: World,
  vertices: number[],
  indices: number[],
): void {
  for (let i = 0; i < coords.length; i += 3) {
    const x = coords[i]!;
    const y = coords[i + 1]!;
    const z = coords[i + 2]!;

    if (world.hasBlock(x, y, z + 1)) continue;

    addQuad(vertices, indices, [
      [x, y, z + 1],
      [x + 1, y, z + 1],
      [x + 1, y + 1, z + 1],
      [x, y + 1, z + 1],
    ]);
  }
}

/** Generates the up (+Y) face for every block coordinate. */
function meshUp(
  coords: ArrayLike<number>,
  world: World,
  vertices: number[],
  indices: number[],
): void {
  for (let i = 0; i < coords.length; i += 3) {
    const x = coords[i]!;
    const y = coords[i + 1]!;
    const z = coords[i + 2]!;

    if (world.hasBlock(x, y + 1, z)) continue;

    addQuad(vertices, indices, [
      [x, y + 1, z],
      [x, y + 1, z + 1],
      [x + 1, y + 1, z + 1],
      [x + 1, y + 1, z],
    ]);
  }
}

/** Generates the left (-X) face for every block coordinate. */
function meshLeft(
  coords: ArrayLike<number>,
  world: World,
  vertices: number[],
  indices: number[],
): void {
  for (let i = 0; i < coords.length; i += 3) {
    const x = coords[i]!;
    const y = coords[i + 1]!;
    const z = coords[i + 2]!;

    if (world.hasBlock(x - 1, y, z)) continue;

    addQuad(vertices, indices, [
      [x, y, z],
      [x, y, z + 1],
      [x, y + 1, z + 1],
      [x, y + 1, z],
    ]);
  }
}

/** Generates the right (+X) face for every block coordinate. */
function meshRight(
  coords: ArrayLike<number>,
  world: World,
  vertices: number[],
  indices: number[],
): void {
  for (let i = 0; i < coords.length; i += 3) {
    const x = coords[i]!;
    const y = coords[i + 1]!;
    const z = coords[i + 2]!;

    if (world.hasBlock(x + 1, y, z)) continue;

    addQuad(vertices, indices, [
      [x + 1, y, z],
      [x + 1, y + 1, z],
      [x + 1, y + 1, z + 1],
      [x + 1, y, z + 1],
    ]);
  }
}

/** Generates the bottom (-Y) face for every block coordinate. */
function meshBottom(
  coords: ArrayLike<number>,
  world: World,
  vertices: number[],
  indices: number[],
): void {
  for (let i = 0; i < coords.length; i += 3) {
    const x = coords[i]!;
    const y = coords[i + 1]!;
    const z = coords[i + 2]!;

    if (world.hasBlock(x, y - 1, z)) continue;

    addQuad(vertices, indices, [
      [x, y, z],
      [x + 1, y, z],
      [x + 1, y, z + 1],
      [x, y, z + 1],
    ]);
  }
}

/** Generates the back (-Z) face for every block coordinate. */
function meshBack(
  coords: ArrayLike<number>,
  world: World,
  vertices: number[],
  indices: number[],
): void {
  for (let i = 0; i < coords.length; i += 3) {
    const x = coords[i]!;
    const y = coords[i + 1]!;
    const z = coords[i + 2]!;

    if (world.hasBlock(x, y, z - 1)) continue;

    addQuad(vertices, indices, [
      [x, y, z],
      [x, y + 1, z],
      [x + 1, y + 1, z],
      [x + 1, y, z],
    ]);
  }
}
