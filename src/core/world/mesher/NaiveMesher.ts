import {
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
} from "../../../gpu/gpuLimits";
import { getBlockFaceTexture } from "../BlockRegistry";
import { Block, type BlockId, type Chunk } from "../chunk/Chunk";
import {
  computePackedAO,
  emptyMeshData,
  FACE_SPECS,
  MeshBuilder,
} from "./MeshBuilder";
import type { BlockSampler, MeshData, Mesher } from "./Mesher";

export class NaiveMesher implements Mesher {
  readonly name = "NaiveMesher";

  mesh(chunk: Chunk, sampler: BlockSampler): MeshData {
    if (chunk.isEmpty) return emptyMeshData();

    const builder = new MeshBuilder();
    const raw = chunk.getRawBlocks();
    const world: [number, number, number] = [0, 0, 0];

    const baseX = chunk.minX;
    const baseY = chunk.minY;
    const baseZ = chunk.minZ;

    let idx = 0;
    for (let y = 0; y < CHUNK_SIZE_Y; y++) {
      world[1] = baseY + y;
      for (let z = 0; z < CHUNK_SIZE_Z; z++) {
        world[2] = baseZ + z;
        for (let x = 0; x < CHUNK_SIZE_X; x++, idx++) {
          const blockId = raw[idx]! as BlockId;
          if (raw[idx] === Block.Air) continue; // Skip air blocks
          world[0] = baseX + x;

          for (const spec of FACE_SPECS) {
            const bx = world[0] + spec.normal[0];
            const by = world[1] + spec.normal[1];
            const bz = world[2] + spec.normal[2];

            if (sampler.hasBlock(bx, by, bz)) continue;

            const packedAO = computePackedAO(sampler, bx, by, bz, spec);
            const texId = getBlockFaceTexture(blockId, spec.face);

            builder.addQuad(
              spec,
              world[spec.dAxis] + spec.planeShift,
              world[spec.uAxis],
              world[spec.vAxis],
              1,
              1,
              packedAO,
              texId,
            );
          }
        }
      }
    }

    return builder.build();
  }
}
