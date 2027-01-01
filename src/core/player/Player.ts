import { createAABBCuboid, type AABB } from "../physics/AABB";
import type { PhysicsBody } from "../physics/PhysicsBody";
import type { InputContext } from "../input/InputRouter";
import type { Camera } from "../camera/Camera";

const STAND_HEIGHT = 1.8;
const CROUCH_HEIGHT = 1.5;
const STAND_EYE_HEIGHT = 1.62;
const CROUCH_EYE_HEIGHT = 1.27;
const PLAYER_WIDTH = 0.6;

const WALK_SPEED = 5.0;
const SPRINT_SPEED = 7.4;
const CROUCH_SPEED = 2.1;
const FLY_SPEED = 14.0;
const FLY_SPRINT_SPEED = 26.0;
const JUMP_VELOCITY = 9.0;

const GROUND_ACCEL = 40.0;
const AIR_ACCEL = 12.0;

const BASE_FOV = 75;
const SPRINT_FOV = 84;
const FOV_LERP_SPEED = 12;
const EYE_LERP_SPEED = 16;

const MOUSE_SENSITIVITY = 0.15;
const MAX_PITCH = 89;

export class Player implements PhysicsBody {
  position: [number, number, number] = [0, 69, 0];
  velocity: [number, number, number] = [0, 0, 0];
  rotation: [number, number] = [45, 0];

  width = PLAYER_WIDTH;
  height = STAND_HEIGHT;

  grounded = false;
  useGravity = true;
  noclip = false;
  preventEdgeFall = false;

  isFlying = false;
  isSprinting = false;
  isCrouching = false;

  private currentEyeHeight = STAND_EYE_HEIGHT;
  private currentFov = BASE_FOV;
  private input: InputContext;
  private readonly camera: Camera;

  constructor(input: InputContext, camera: Camera) {
    this.input = input;
    this.camera = camera;
    this.syncCamera(1);
  }

  update(dt: number): void {
    const rawMouseDelta = this.input.consumeMouseDelta();
    this.rotation[0] -= rawMouseDelta.x * MOUSE_SENSITIVITY;
    this.rotation[1] -= rawMouseDelta.y * MOUSE_SENSITIVITY;
    this.rotation[1] = Math.max(
      -MAX_PITCH,
      Math.min(MAX_PITCH, this.rotation[1]),
    );

    if (this.rotation[0] < 0) this.rotation[0] += 360;
    if (this.rotation[0] >= 360) this.rotation[0] -= 360;

    // FLY MODE GO VROOOOOOOOOOOMMMM!!
    if (this.input.consume("toggleFly")) {
      this.isFlying = !this.isFlying;
      this.useGravity = !this.isFlying;
      this.preventEdgeFall = !this.isFlying;
      if (this.isFlying) {
        this.velocity[1] = 0;
        this.grounded = false;
        this.isCrouching = false;
        this.height = STAND_HEIGHT;
      }
    }

    let localX = this.input.getAxis("moveLeft", "moveRight");
    let localZ = this.input.getAxis("moveForward", "moveBack");
    const movingForward = localZ < 0;

    const length = Math.hypot(localX, localZ);
    if (length > 0) {
      localX /= length;
      localZ /= length;
    }

    const yaw = (this.rotation[0] * Math.PI) / 180;
    const wishX = localX * Math.cos(yaw) + localZ * Math.sin(yaw);
    const wishZ = -localX * Math.sin(yaw) + localZ * Math.cos(yaw);

    if (this.isFlying) {
      let localY = this.input.getAxis("descend", "jump");
      const speed = this.input.isHeld("sprint") ? FLY_SPRINT_SPEED : FLY_SPEED;
      this.isSprinting = this.input.isHeld("sprint") && length > 0;
      this.velocity[0] = wishX * speed;
      this.velocity[1] = localY * speed;
      this.velocity[2] = wishZ * speed;
      return;
    }

    const wantsToCrouch = this.input.isHeld("crouch");
    if (wantsToCrouch) {
      this.isCrouching = true;
      this.height = CROUCH_HEIGHT;
    } else if (this.isCrouching) {
      this.isCrouching = false;
      this.height = STAND_HEIGHT;
    }
    this.preventEdgeFall = this.isCrouching;

    this.isSprinting =
      !this.isCrouching && movingForward && this.input.isHeld("sprint");

    const moveSpeed = this.isCrouching
      ? CROUCH_SPEED
      : this.isSprinting
        ? SPRINT_SPEED
        : WALK_SPEED;

    const targetX = wishX * moveSpeed;
    const targetZ = wishZ * moveSpeed;

    const accel = this.grounded ? GROUND_ACCEL : AIR_ACCEL;
    const blend = Math.min(1, accel * dt);

    this.velocity[0] += (targetX - this.velocity[0]) * blend;
    this.velocity[2] += (targetZ - this.velocity[2]) * blend;

    if (this.grounded && this.input.isHeld("jump")) {
      this.velocity[1] = JUMP_VELOCITY;
      this.grounded = false;
    }
  }

  getAABB(): AABB {
    return createAABBCuboid(
      this.position[0],
      this.position[1],
      this.position[2],
      this.width,
      this.height,
    );
  }

  syncCamera(dt: number): void {
    const targetEye = this.isCrouching ? CROUCH_EYE_HEIGHT : STAND_EYE_HEIGHT;
    const eyeT = 1 - Math.exp(-EYE_LERP_SPEED * dt);
    this.currentEyeHeight += (targetEye - this.currentEyeHeight) * eyeT;

    const targetFov = this.isSprinting ? SPRINT_FOV : BASE_FOV;
    const fovT = 1 - Math.exp(-FOV_LERP_SPEED * dt);
    this.currentFov += (targetFov - this.currentFov) * fovT;

    this.camera.setFov(this.currentFov);
    this.camera.setTransform(
      this.position.map(
        (v, i) => v + (i === 1 ? this.currentEyeHeight : 0),
      ) as [number, number, number],
      this.rotation[0],
      this.rotation[1],
    );
  }

  // === Debug ===
  get PlayerSnap() {
    return {
      position: [...this.position] as [number, number, number],
      rotation: [...this.rotation] as [number, number],
      grounded: this.grounded,
      isFlying: this.isFlying,
      isSprinting: this.isSprinting,
      isCrouching: this.isCrouching,
    };
  }
}
