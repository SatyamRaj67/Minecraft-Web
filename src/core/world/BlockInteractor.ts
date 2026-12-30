import { globalBus, type Unsubscribe } from "../events/EventBus";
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

  private readonly canvas: HTMLCanvasElement;
  private readonly world: World;
  private readonly player: Player;

  private unsubs: Unsubscribe[] = [];

  constructor(canvas: HTMLCanvasElement, world: World, player: Player) {
    this.canvas = canvas;
    this.world = world;
    this.player = player;

    this.unsubs.push(
      globalBus.on("input:mouseDown", this.onMouseDown),
      globalBus.on("input:keyDown", this.onKeyDown),
    );
  }

  private onMouseDown = (button: number) => {
    if (!this.currentHit) return;
    if (document.pointerLockElement !== this.canvas) return;

    switch (button) {
      case 0:
        const [bx, by, bz] = this.currentHit.block;
        this.world.setBlock(bx, by, bz, Block.Air);
        break;

      case 2:
        const [px, py, pz] = this.currentHit.place;
        const pos = this.player.PlayerSnap.position;

        const inCameraVoxel =
          Math.floor(pos[0]) === px &&
          Math.floor(pos[1]) === py &&
          Math.floor(pos[2]) === pz;

        if (!inCameraVoxel) {
          this.world.setBlock(px, py, pz, this.selectedBlock);
        }
    }
  };

  private onKeyDown = (code: string, repeat: boolean) => {
    if (repeat) return;
    if (!this.currentHit) return;

    const currentIndex = PLACEABLE_BLOCKS.indexOf(this.selectedBlock);

    switch (code) {
      case "BracketLeft":
        const prevIndex =
          (currentIndex - 1 + PLACEABLE_BLOCKS.length) %
          PLACEABLE_BLOCKS.length;
        this.selectedBlock = PLACEABLE_BLOCKS[prevIndex]!;
        break;
      case "BracketRight":
        const nextIndex = (currentIndex + 1) % PLACEABLE_BLOCKS.length;
        this.selectedBlock = PLACEABLE_BLOCKS[nextIndex]!;
        break;
    }
  };

  update(): VoxelHit | null {
    const v = this.player.getCameraMatrix();
    const lookDir: [number, number, number] = [-v[2]!, -v[6]!, -v[10]!];

    const tx = v[12]!,
      ty = v[13]!,
      tz = v[14]!;
    const origin: [number, number, number] = [
      -(v[0]! * tx + v[1]! * ty + v[2]! * tz),
      -(v[4]! * tx + v[5]! * ty + v[6]! * tz),
      -(v[8]! * tx + v[9]! * ty + v[10]! * tz),
    ];

    this.currentHit = Raycast(this.world, origin, lookDir, this.reach);
    return this.currentHit;
  }

  destroy(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
  }
}
