// export interface MeshData {
//   vertices: Float32Array;
//   indices: Uint32Array;
//   indexCount: number;
// }

// interface Face {
//   normal: [number, number, number];
//   vertices: [number, number, number][];
//   uvs: [number, number][];
// }

// const FACES: Face[] = [
//   {
//     // +X (right)
//     normal: [1, 0, 0],
//     vertices: [
//       [1, 0, 1],
//       [1, 0, 0],
//       [1, 1, 0],
//       [1, 1, 1],
//     ],
//     uvs: [
//       [0, 1],
//       [1, 1],
//       [1, 0],
//       [0, 0],
//     ],
//   },
//   {
//     // -X (left)
//     normal: [-1, 0, 0],
//     vertices: [
//       [0, 0, 0],
//       [0, 0, 1],
//       [0, 1, 1],
//       [0, 1, 0],
//     ],
//     uvs: [
//       [0, 1],
//       [1, 1],
//       [1, 0],
//       [0, 0],
//     ],
//   },
//   {
//     // +Y (top)
//     normal: [0, 1, 0],
//     vertices: [
//       [0, 1, 1],
//       [1, 1, 1],
//       [1, 1, 0],
//       [0, 1, 0],
//     ],
//     uvs: [
//       [0, 1],
//       [1, 1],
//       [1, 0],
//       [0, 0],
//     ],
//   },
//   {
//     // -Y (bottom)
//     normal: [0, -1, 0],
//     vertices: [
//       [0, 0, 0],
//       [1, 0, 0],
//       [1, 0, 1],
//       [0, 0, 1],
//     ],
//     uvs: [
//       [0, 1],
//       [1, 1],
//       [1, 0],
//       [0, 0],
//     ],
//   },
//   {
//     // +Z (front)
//     normal: [0, 0, 1],
//     vertices: [
//       [0, 0, 1],
//       [1, 0, 1],
//       [1, 1, 1],
//       [0, 1, 1],
//     ],
//     uvs: [
//       [0, 1],
//       [1, 1],
//       [1, 0],
//       [0, 0],
//     ],
//   },
//   {
//     // -Z (back)
//     normal: [0, 0, -1],
//     vertices: [
//       [1, 0, 0],
//       [0, 0, 0],
//       [0, 1, 0],
//       [1, 1, 0],
//     ],
//     uvs: [
//       [0, 1],
//       [1, 1],
//       [1, 0],
//       [0, 0],
//     ],
//   },
// ];

// const QUAD_INDICES = [0, 1, 2, 0, 2, 3];

// /**
//  * Meshes the world by taking coords in [x0, y0, z0, x1, y1, z1, ...] format and returning a MeshData object.
//  * @param coords The coordinates of the block to mesh.
//  */
// export function mesh(coords: ArrayLike<number>): MeshData {
//   const voxelCount = Math.floor(coords.length / 3);

//   const vertices = new Float32Array(voxelCount * 4 * 5); 
//   const indices = new Uint32Array(voxelCount * 6);
// }