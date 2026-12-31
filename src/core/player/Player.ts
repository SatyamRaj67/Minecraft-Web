import { mat4 } from "wgpu-matrix";
import type { InputManager } from "../input/InputManager";
import { createAABBCuboid, type AABB } from "../physics/AABB";
import type { PhysicsBody } from "../physics/PhysicsBody";

const EYE_HEIGHT = 1.62;
const PLAYER_WIDTH = 0.6;
const PLAYER_HEIGHT = 1.8;

const WALK_SPEED = 5.5;
const FLY_SPEED = 14.0;
const JUMP_VELOCITY = 9.0;

const GROUND_ACCEL = 20.0;
const AIR_ACCEL = 12.0;

const MOUSE_SENSITIVITY = 0.15;
const MAX_PITCH = 89;

export class Player implements PhysicsBody{
  position: [number, number, number];
  velocity: [number, number, number];
  rotation: [number, number];

  readonly width = PLAYER_WIDTH;
  readonly height = PLAYER_HEIGHT;

  grounded = false;
  useGravity = true;
  noclip = false;
  isFlying = false;

  private inputManager: InputManager;

  constructor(inputManager: InputManager) {
    this.position = [0, 69, 0];
    this.velocity = [0, 0, 0];
    this.rotation = [225, 0];

    this.inputManager = inputManager;
  }

  update(dt: number): void {
    const rawMouseDelta = this.inputManager.consumeMouseDelta();
    this.rotation[0] -= rawMouseDelta.x * MOUSE_SENSITIVITY;
    this.rotation[1] -= rawMouseDelta.y * MOUSE_SENSITIVITY;
    this.rotation[1] = Math.max(
      -MAX_PITCH,
      Math.min(MAX_PITCH, this.rotation[1]),
    );

    if (this.rotation[0] < 0) this.rotation[0] += 360;
    if (this.rotation[0] >= 360) this.rotation[0] -= 360;

    // FLY MODE GO VROOOOOOOOOOOMMMM!!
    if (this.inputManager.wasPressed("Key:KeyF")) {
      this.isFlying = !this.isFlying;
      this.useGravity = !this.isFlying;
      if (this.isFlying) {
        this.velocity[1] = 0;
        this.grounded = false;
      }
    }

    let localX = 0;
    let localZ = 0;
    if (this.inputManager.isHeld("Key:KeyA")) localX -= 1;
    if (this.inputManager.isHeld("Key:KeyD")) localX += 1;
    if (this.inputManager.isHeld("Key:KeyW")) localZ -= 1;
    if (this.inputManager.isHeld("Key:KeyS")) localZ += 1;

    const length = Math.hypot(localX, localZ);
    if (length > 0) {
      localX /= length;
      localZ /= length;
    }

    const yaw = (this.rotation[0] * Math.PI) / 180;
    const wishX = localX * Math.cos(yaw) + localZ * Math.sin(yaw);
    const wishZ = -localX * Math.sin(yaw) + localZ * Math.cos(yaw);

    if (this.isFlying) {
      let localY = 0;
      if (this.inputManager.isHeld("Key:Space")) localY += 1;
      if (this.inputManager.isHeld("Key:ShiftLeft")) localY -= 1;

      localX = wishX * FLY_SPEED;
      this.velocity[1] = localY * FLY_SPEED;
      this.velocity[2] = wishZ * FLY_SPEED;
    } else {
      const targetX = wishX * WALK_SPEED;
      const targetZ = wishZ * WALK_SPEED;

      const accel = this.grounded ? GROUND_ACCEL : AIR_ACCEL;
      const blend = Math.min(1, accel * dt);

      this.velocity[0] += (targetX - this.velocity[0]) * blend;
      this.velocity[2] += (targetZ - this.velocity[2]) * blend;

      if (this.grounded && this.inputManager.isHeld("Key:Space")) {
        this.velocity[1] = JUMP_VELOCITY;
        this.grounded = false;
      }
    }
  }

  getCameraMatrix(): Float32Array {
    const cameraMatrix = mat4.create();

    const yaw = (this.rotation[0] * Math.PI) / 180;
    const pitch = (this.rotation[1] * Math.PI) / 180;

    mat4.identity(cameraMatrix);
    mat4.rotateX(cameraMatrix, -pitch, cameraMatrix);
    mat4.rotateY(cameraMatrix, -yaw, cameraMatrix);

    mat4.translate(
      cameraMatrix,
      [-this.position[0], -this.position[1] - EYE_HEIGHT, -this.position[2]],
      cameraMatrix,
    );

    return cameraMatrix;
  }

  getAABB(): AABB {
    return createAABBCuboid(
      this.position[0],
      this.position[1],
      this.position[2],
      PLAYER_WIDTH,
      PLAYER_HEIGHT,
    );
  }

  // === Debug ===
  get PlayerSnap() {
    return {
      position: [...this.position] as [number, number, number],
      rotation: [...this.rotation] as [number, number],
      grounded: this.grounded,
      isFlying: this.isFlying,
    };
  }
}
