import {
  DEBUG_OVERLAY_UPDATE_INTERVAL,
  type DebugOverlay,
} from "./DebugOverlay";
import type { Player } from "../core/player/Player";
import type { Chunk } from "../core/world/Chunk";

export class DebugPanels {
  private overlay: DebugOverlay;

  constructor(overlay: DebugOverlay) {
    this.overlay = overlay;
  }

  PlayerPlugin(player: Player, expanded: boolean = false): void {
    const state = {
      position: "(0.0, 0.0, 0.0)",
      rotation: "(0.0°, 0.0°)",
    };

    const folder = this.overlay.addFolder("Player", expanded);
    folder.addBinding(state, "position", {
      readonly: true,
      label: "Position",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    folder.addBinding(state, "rotation", {
      readonly: true,
      label: "Rotation",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });

    this.overlay.addPlugin(() => {
      const snap = player.PlayerSnap;
      state.position = `(${snap.position[0].toFixed(1)}, ${snap.position[1].toFixed(1)}, ${snap.position[2].toFixed(1)})`;
      state.rotation = `(${snap.rotation[0].toFixed(1)}°, ${snap.rotation[1].toFixed(1)}°)`;
    });
  }

  WorldPlugin(world: Chunk, expanded: boolean = false): void {
    const state = {
      chunkGen: "0.00 ms",
    };

    const folder = this.overlay.addFolder("World", expanded);
    folder.addBinding(state, "chunkGen", {
      readonly: true,
      label: "Chunk Gen",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });

    this.overlay.addPlugin(() => {
      const snap = world.worldSnapshot();
      state.chunkGen = `${snap.chunkGenTime.toFixed(2)} ms`;
    });
  }
}
