import {
  CHUNK_SIZE,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
  CHUNK_VOLUME,
} from "../../../gpu/gpuLimits";
import { BinaryGreedyMesher } from "../mesher/BinaryGreedyMesher";
import { GreedyMesher } from "../mesher/GreedyMesher";
import type { MeshableChunk, Mesher } from "../mesher/Mesher";
import { NaiveMesher } from "../mesher/NaiveMesher";
import { TerrainGenerator } from "../gen/TerrainGenerator";
import {
  ChunkSampler,
  PADDED_AREA,
  PADDED_SIZE,
  type WorkerRequest,
  type WorkerResponse,
} from "./workerProtocol";

/**
 * Applies a scope to snipe down and avoid shit.
 * Basically, TYPESAFE WORKERS!!
 */
const workerScope = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void;
};

const generator = new TerrainGenerator();
const sampler = new ChunkSampler();

const center = new Uint8Array(CHUNK_VOLUME);

const Naive = new NaiveMesher();
const Greedy = new GreedyMesher();
const Binary = new BinaryGreedyMesher();

const meshers: Record<string, Mesher> = {
  [Naive.name]: Naive,
  [Greedy.name]: Greedy,
  [Binary.name]: Binary,
};

function extractCenter(blocks: Uint8Array): Uint8Array {
  for (let y = 0; y < CHUNK_SIZE_Y; y++) {
    const yBase = (y + 1) * PADDED_AREA;
    for (let z = 0; z < CHUNK_SIZE_Z; z++) {
      const src = yBase + (z + 1) * PADDED_SIZE + 1;
      center.set(blocks.subarray(src, src + CHUNK_SIZE), (y << 10) | (z << 5));
    }
  }

  return center;
}

workerScope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  if (msg.type === "generate") {
    const t0 = performance.now();
    const { blocks, solidCount } = generator.generate(msg.cx, msg.cy, msg.cz);
    const durationMs = performance.now() - t0;

    const transfer: Transferable[] = blocks ? [blocks.buffer] : [];

    workerScope.postMessage(
      {
        type: "generated",
        key: msg.key,
        blocks,
        solidCount,
        durationMs,
      },
      transfer,
    );
    return;
  }

  if (msg.type === "mesh") {
    const t0 = performance.now();
    const minX = msg.cx * CHUNK_SIZE_X;
    const minY = msg.cy * CHUNK_SIZE_Y;
    const minZ = msg.cz * CHUNK_SIZE_Z;

    const center = extractCenter(msg.blocks);
    sampler.bind(minX, minY, minZ, msg.blocks);

    const chunk: MeshableChunk = {
      cx: msg.cx,
      cy: msg.cy,
      cz: msg.cz,
      minX,
      minY,
      minZ,
      isEmpty: false,
      getRawBlocks: () => center,
    };

    // Default: Binary Greedy Mesher
    const mesher = meshers[msg.mesherName] ?? Binary;

    const meshData = mesher.mesh(chunk, sampler);
    const durationMs = performance.now() - t0;

    const transfer: Transferable[] = [];

    if (meshData.vertices.byteLength > 0) transfer.push(meshData.vertices);
    if (meshData.indices.byteLength > 0) transfer.push(meshData.indices.buffer);
    if (meshData.wireframeIndices.byteLength > 0)
      transfer.push(meshData.wireframeIndices.buffer);

    workerScope.postMessage(
      {
        type: "meshed",
        key: msg.key,
        version: msg.version,
        vertices: meshData.vertices,
        indices: meshData.indices,
        wireframeIndices: meshData.wireframeIndices,
        durationMs,
      },
      transfer,
    );
  }
};
