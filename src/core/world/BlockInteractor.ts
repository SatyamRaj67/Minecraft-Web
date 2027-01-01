import type { Camera } from "../camera/Camera";
import type { InputContext } from "../input/InputRouter";
import { createAABBBlock, testAABB } from "../physics/AABB";
import type { Player } from "../player/Player";
import { Block, type BlockId } from "./chunk/Chunk";
import { Raycast, type VoxelHit } from "./Raycast";
import type { World } from "./World";

const PLACEABLE_BLOCKS: readonly BlockId[] = [
  Block.Grass,
  Block.Dirt,
  Block.Stone,
  Block.Deepslate,
  Block.Snow,
];

export class BlockInteractor {
  currentHit: VoxelHit | null = null;
  selectedBlock: BlockId = Block.Stone;
  reach = 8;

  private readonly world: World;
  private readonly player: Player;
  private readonly input: InputContext;
  private readonly camera: Camera;

  constructor(input: InputContext, world: World, player: Player, camera: Camera) {
    this.input = input;
    this.world = world;
    this.player = player;
    this.camera = camera;
  }

  update(): VoxelHit | null {
    if (this.input.consume("slotPrev")) {
      const idx = PLACEABLE_BLOCKS.indexOf(this.selectedBlock);
      this.selectedBlock =
        PLACEABLE_BLOCKS[
          (idx - 1 + PLACEABLE_BLOCKS.length) % PLACEABLE_BLOCKS.length
        ]!;
    } else if (this.input.consume("slotNext")) {
      const idx = PLACEABLE_BLOCKS.indexOf(this.selectedBlock);
      this.selectedBlock =
        PLACEABLE_BLOCKS[(idx + 1) % PLACEABLE_BLOCKS.length]!;
    }

    this.currentHit = Raycast(this.world, this.camera.position, this.camera.forward, this.reach);

    if (this.currentHit) {
      if (this.input.consume("breakBlock")) {
        const [bx, by, bz] = this.currentHit.block;
        this.world.setBlock(bx, by, bz, Block.Air);
      } else if (this.input.consume("placeBlock")) {
        const [px, py, pz] = this.currentHit.place;
        if (!testAABB(this.player.getAABB(), createAABBBlock(px, py, pz))) {
          this.world.setBlock(px, py, pz, this.selectedBlock);
        }
      }
    }

    return this.currentHit;
  }

  destroy(): void {}
}
