export class WorldGenerator {
  private vertexData: Float32Array;
  private indexData: Uint16Array;

  constructor() {
    this.vertexData = new Float32Array([]);
    this.indexData = new Uint16Array([]);
  }

  /**
   * Generates a block at a particular position in the world.
   * @param x
   * @param y
   * @param z
   * @returns {vertices: Float32Array, indices: Uint16Array} - The vertex and index data for the block.
   */
  generateBlock(
    x: number,
    y: number,
    z: number,
  ): { vertices: Float32Array; indices: Uint16Array } {
    // ! Please change the format in `Renderer.ts` if you change this format
    // * Last Format: [x, y, z, u, v]
    const vertices = new Float32Array([
      x,
      y,
      z + 1,
      0,
      0,
      x + 1,
      y,
      z + 1,
      1,
      0,
      x + 1,
      y + 1,
      z + 1,
      1,
      1,
      x,
      y + 1,
      z + 1,
      0,
      1,
    ]);

    const indices = new Uint16Array([0, 1, 2, 2, 3, 0]);

    return { vertices, indices };
  }
}
