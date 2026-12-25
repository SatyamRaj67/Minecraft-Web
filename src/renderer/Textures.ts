import type { TextureSource } from "../core/world/BlockRegistry";

/**
 * Textures.ts
 *
 * This file contains the Textures class, which is responsible for loading and managing textures in the WebGPU context.
 * It provides methods to create GPU textures from image URLs and handles the necessary GPU operations.
 */
export class Textures {
  private device: GPUDevice;

  /**
   * Initializes the Textures class with the provided GPU device.
   * @param device GPUDevice
   */
  constructor(device: GPUDevice) {
    this.device = device;
  }

  /**
   * Creates a GPU texture from an image URL.
   * @param url The URL of the image to create the texture from.
   * @param format The format of the texture. If not provided, it defaults to "rgba8unorm".
   * @returns A Promise resolving to the created GPUTexture.
   */
  async createTexture(
    url: string,
    format: GPUTextureFormat = "rgba8unorm",
    tileSize: number = 16,
  ): Promise<GPUTexture> {
    const source = await this.loadImageBitmap(url, tileSize);
    const texture = this.device.createTexture({
      label: `Texture_${url}`,
      format: format,
      size: {
        width: source.width,
        height: source.height,
      },
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.device.queue.copyExternalImageToTexture(
      { source },
      { texture },
      { width: source.width, height: source.height },
    );
    source.close();
    return texture;
  }

  /**
   * Creates a GPU texture array from an array of texture sources.
   * @param sources An array of TextureSource objects.
   * @param format The format of the texture. If not provided, it defaults to "rgba8unorm".
   * @param tileSize The size of each tile in the texture array. If not provided, it defaults to 16.
   * @returns A Promise resolving to the created GPUTexture.
   */
  async createTextureArray(
    sources: readonly TextureSource[],
    format: GPUTextureFormat = "rgba8unorm",
    tileSize: number = 16,
  ): Promise<GPUTexture> {
    if (sources.length === 0) {
      throw new Error("createTextureArray: sources array is empty.");
    }

    const texture = this.device.createTexture({
      label: `Block Texture Array`,
      format: format,
      size: {
        width: tileSize,
        height: tileSize,
        depthOrArrayLayers: sources.length,
      },
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });

    await Promise.all(
      sources.map(async (src, layer) => {
        const bitmap = await this.loadImageBitmap(src.url, tileSize);
        this.device.queue.copyExternalImageToTexture(
          { source: bitmap },
          { texture, origin: { x: 0, y: 0, z: layer } },
          { width: tileSize, height: tileSize },
        );
        bitmap.close();
      }),
    );

    return texture;
  }

  //   === Private Methods ===
  private async loadImageBitmap(
    url: string,
    tileSize?: number,
  ): Promise<ImageBitmap> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load texture "${url}": ${response.status}`);
    }
    const blob = await response.blob();
    if (tileSize !== undefined) {
      return await createImageBitmap(blob, {
        resizeWidth: tileSize,
        resizeHeight: tileSize,
        resizeQuality: "pixelated",
      });
    }

    return await createImageBitmap(blob);
  }
}
