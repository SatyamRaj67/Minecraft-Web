import type Timestamp from "../Timestamp";

export interface RenderPass {
  readonly name: string;
  lastDrawCallCount?: number;
  lastTriangleCount?: number;

  /**
   * Runs on the start of the Renderer
   * @param device GPUDevice
   * @param format GPUTextureFormat
   * @param timestamp Timestamp
   */
  onInit(
    device: GPUDevice,
    format: GPUTextureFormat,
    timestamp: Timestamp,
  ): void;

  /**
   * Runs on the resize of the Renderer
   * @param width number
   * @param height number
   */
  onResize?(width: number, height: number): void;

  /**
   * Runs every frame of the Renderer
   * @param encoder GPUCommandEncoder
   * @param resources ReadonlyMap<string, GPUTextureView>
   */
  execute(
    encoder: GPUCommandEncoder,
    resources: ReadonlyMap<string, GPUTextureView>,
  ): void;

  /**
   * Runs on the destroy of the Renderer
   */
  onDestroy(): void;
}
