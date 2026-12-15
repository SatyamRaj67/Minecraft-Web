export class World {
  private blockCoords = new Int32Array([0, 1, 0, 0, 0, 0, 0, -1, 0]);

  getBlockCoords(): Int32Array {
    return this.blockCoords;
  }
}
