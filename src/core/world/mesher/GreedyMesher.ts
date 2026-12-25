import { CHUNK_SHIFT, CHUNK_SIZE } from "../../../gpu/gpuLimits";
import { getBlockFaceTexture } from "../BlockRegistry";
import { Block, type BlockId, type Chunk } from "../chunk/Chunk";
import {
  canMergeU,
  canMergeV,
  computePackedAO,
  emptyMeshData,
  FACE_SPECS,
  MeshBuilder,
} from "./MeshBuilder";
import type { BlockSampler, MeshData, Mesher } from "./Mesher";

export class GreedyMesher implements Mesher {
  readonly name = "GreedyMesher";

  private readonly mask = new Uint16Array(CHUNK_SIZE * CHUNK_SIZE);

  mesh(chunk: Chunk, sampler: BlockSampler): MeshData {
    if (chunk.isEmpty) return emptyMeshData();

    const builder = new MeshBuilder();
    const raw = chunk.getRawBlocks();
    const base: [number, number, number] = [chunk.minX, chunk.minY, chunk.minZ];
    const local: [number, number, number] = [0, 0, 0];

    for (const spec of FACE_SPECS) {
      const { dAxis, uAxis, vAxis, planeShift, normal } = spec;
      const [nx, ny, nz] = normal;

      for (let d = 0; d < CHUNK_SIZE; d++) {
        local[dAxis] = d;
        let exposed = 0;

        for (let v = 0; v < CHUNK_SIZE; v++) {
          local[vAxis] = v;
          const rowBase = v << CHUNK_SHIFT;

          for (let u = 0; u < CHUNK_SIZE; u++) {
            local[uAxis] = u;
            const blockId = raw[(local[1] << 10) | (local[2] << 5) | local[0]]!;
            if (blockId === Block.Air) {
              this.mask[rowBase | u] = 0;
              continue;
            }

            const bx = base[0] + local[0] + nx;
            const by = base[1] + local[1] + ny;
            const bz = base[2] + local[2] + nz;

            if (sampler.hasBlock(bx, by, bz)) {
              this.mask[rowBase | u] = 0;
              continue;
            }

            const packedAO = computePackedAO(sampler, bx, by, bz, spec);
            this.mask[rowBase | u] = blockId | (packedAO << 8);
            exposed++;
          }
        }

        if (exposed === 0) continue;

        const planeWorldD = base[dAxis] + d + planeShift;

        for (let v = 0; v < CHUNK_SIZE; v++) {
          const vRow = v << CHUNK_SHIFT;
          let u = 0;

          while (u < CHUNK_SIZE) {
            const key = this.mask[vRow | u]!;
            if (key === 0) {
              u++;
              continue;
            }

            const packedAO = key >> 8;

            const blockId = (key & 0xff) as BlockId;
            const texId = getBlockFaceTexture(blockId, spec.face);

            // Stretching in the width first +u
            let w = 1;
            if (canMergeU(packedAO)) {
              while (u + w < CHUNK_SIZE && this.mask[vRow | (u + w)] === key) {
                w++;
              }
            }

            // Stretching in the height +v
            let h = 1;
            if (canMergeV(packedAO)) {
              expandV: while (v + h < CHUNK_SIZE) {
                const nextRow = (v + h) << CHUNK_SHIFT;
                for (let du = 0; du < w; du++) {
                  if (this.mask[nextRow | (u + du)] !== key) break expandV;
                }
                h++;
              }
            }

            builder.addQuad(
              spec,
              planeWorldD,
              base[uAxis] + u,
              base[vAxis] + v,
              w,
              h,
              packedAO,
              texId,
            );

            // Clear the triangles you already checked for, so they don't come back
            for (let dv = 0; dv < h; dv++) {
              const clearRow = (v + dv) << CHUNK_SHIFT;
              for (let du = 0; du < w; du++) {
                this.mask[clearRow | (u + du)] = 0;
              }
            }

            u += w;
          }
        }
      }
    }

    return builder.build();
  }
}
