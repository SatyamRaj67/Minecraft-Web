export interface PhysicsBody {
  /**Bottom-center Position*/
  position: [number, number, number];
  velocity: [number, number, number];

  width: number;
  height: number;

  grounded: boolean;
  useGravity: boolean;
  noclip: boolean;
  preventEdgeFall: boolean;
}
