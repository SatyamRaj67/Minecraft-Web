import { mat4, type Mat4 } from "wgpu-matrix";

const DEG2RAD = Math.PI / 180;

export interface CameraConfig {
  fov?: number;
  aspect?: number;
  near?: number;
  far?: number;
}

export class Camera {
  readonly position: [number, number, number] = [0, 0, 0];
  yaw: number = 0;
  pitch: number = 0;

  fov: number;
  aspect: number;
  near: number;
  far: number;

  private readonly _view: Mat4 = mat4.create();
  private readonly _proj: Mat4 = mat4.create();
  private readonly _viewProj: Mat4 = mat4.create();
  private readonly _invViewProj: Mat4 = mat4.create();

  private readonly _forward: [number, number, number] = [0, 0, -1];
  private readonly _right: [number, number, number] = [1, 0, 0];

  private viewDirty = true;
  private projDirty = true;
  private combinedDirty = true;

  constructor(config?: CameraConfig) {
    this.fov = config?.fov ?? 75;
    this.aspect = config?.aspect ?? 16 / 9;
    this.near = config?.near ?? 0.1;
    this.far = config?.far ?? 1000;
  }

  setTransform(
    position: [number, number, number],
    yaw: number,
    pitch: number,
  ): void {
    this.position[0] = position[0];
    this.position[1] = position[1];
    this.position[2] = position[2];
    this.yaw = yaw;
    this.pitch = pitch;
    this.viewDirty = true;
    this.combinedDirty = true;
  }

  setAspect(width: number, height: number): void {
    const aspect = width / Math.max(height, 1);
    if (this.aspect === aspect) return;

    this.aspect = aspect;
    this.projDirty = true;
    this.combinedDirty = true;
  }

  setFov(fov: number): void {
    if (Math.abs(fov - this.fov) < 1e-4) return;

    this.fov = fov;
    this.projDirty = true;
    this.combinedDirty = true;
  }

  get viewMatrix(): Mat4 {
    if (this.viewDirty) this.rebuildView();
    return this._view;
  }

  get projectionMatrix(): Mat4 {
    if (this.projDirty) this.rebuildProj();
    return this._proj;
  }

  get viewProjMatrix(): Mat4 {
    if (this.combinedDirty) this.rebuildCombined();
    return this._viewProj;
  }

  get invViewProjMatrix(): Mat4 {
    if (this.viewDirty) this.rebuildView();
    if (this.projDirty) this.rebuildProj();
    if (this.combinedDirty) this.rebuildCombined();
    return this._invViewProj;
  }

  get forward(): readonly [number, number, number] {
    if (this.viewDirty) this.rebuildView();
    return this._forward;
  }

  get right(): readonly [number, number, number] {
    if (this.viewDirty) this.rebuildView();
    return this._right;
  }

  //   === Private Helpers ===
  private rebuildView(): void {
    const yawRad = this.yaw * DEG2RAD;
    const pitchRad = this.pitch * DEG2RAD;

    const sinY = Math.sin(yawRad);
    const cosY = Math.cos(yawRad);
    const sinP = Math.sin(pitchRad);
    const cosP = Math.cos(pitchRad);

    this._forward[0] = -sinY * cosP;
    this._forward[1] = sinP;
    this._forward[2] = -cosY * cosP;

    this._right[0] = cosY;
    this._right[1] = 0;
    this._right[2] = -sinY;

    mat4.identity(this._view);
    mat4.rotateX(this._view, -pitchRad, this._view);
    mat4.rotateY(this._view, -yawRad, this._view);
    mat4.translate(
      this._view,
      [-this.position[0], -this.position[1], -this.position[2]],
      this._view,
    );

    this.viewDirty = false;
  }

  private rebuildProj(): void {
    mat4.perspective(
      this.fov * DEG2RAD,
      this.aspect,
      this.near,
      this.far,
      this._proj,
    );
    this.projDirty = false;
  }

  private rebuildCombined(): void {
    mat4.multiply(this._proj, this._view, this._viewProj);
    mat4.invert(this._viewProj, this._invViewProj);
    this.combinedDirty = false;
  }
}
