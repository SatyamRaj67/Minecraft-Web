export interface PhysicsBody {
  /**Bottom-center Position*/
  position: [number, number, number];
  velocity: [number, number, number];

  readonly width: number;
  readonly height: number;

  grounded: boolean;
  useGravity: boolean;
  noclip: boolean;
}
