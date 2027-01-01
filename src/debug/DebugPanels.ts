import {
  DEBUG_OVERLAY_UPDATE_INTERVAL,
  type DebugOverlay,
} from "./DebugOverlay";
import type { Player } from "../core/player/Player";
import {
  defaultRenderSettings,
  renderSettings,
} from "../renderer/RenderSettings";
import type { FolderApi } from "tweakpane";
import type { World } from "../core/world/World";
import type { Mesher } from "../core/world/mesher/Mesher";
import { NaiveMesher } from "../core/world/mesher/NaiveMesher";
import { GreedyMesher } from "../core/world/mesher/GreedyMesher";
import { BinaryGreedyMesher } from "../core/world/mesher/BinaryGreedyMesher";
import type { ChunkManagerConfig } from "../core/world/chunk/ChunkManager";
import type { InputContext } from "../core/input/InputRouter";

export class DebugPanels {
  private overlay: DebugOverlay;

  private verboseFolder: FolderApi;
  
  private readonly debugInput: InputContext;

  constructor(overlay: DebugOverlay, debugInput: InputContext) {
    this.overlay = overlay;
    this.debugInput = debugInput;

    this.verboseFolder = this.overlay.addFolder("Verbose", false);
  }

  PlayerPlugin(player: Player, expanded: boolean = false): void {
    const state = {
      position: "(0.0, 0.0, 0.0)",
      rotation: "(0.0°, 0.0°)",
    };

    const folder = this.verboseFolder.addFolder({
      title: "Player",
      expanded: expanded,
    });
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

  WorldPlugin(world: World, expanded: boolean = true): void {
    const naive = new NaiveMesher();
    const greedy = new GreedyMesher();
    const binary = new BinaryGreedyMesher();

    const meshers: Record<string, Mesher> = {
      [naive.name]: naive,
      [greedy.name]: greedy,
      [binary.name]: binary,
    };

    const state = {
      active: world.chunks.getMesherName(),
      avgChunkMs: "0.00 ms",
      naiveResult: "-",
      greedyResult: "-",
      binaryResult: "-",
    };

    const config: ChunkManagerConfig = {
      renderDistance: world.chunks.renderDistance,
    };

    const folder = this.overlay.addFolder("World", expanded);

    const mesherAndBenchTabs = folder.addTab({
      pages: [{ title: "Mesher" }, { title: "Info" }, { title: "Culling" }],
    });
    const mesherFolder = mesherAndBenchTabs.pages[0]!;
    const benchFolder = mesherAndBenchTabs.pages[1]!;
    const cullingFolder = mesherAndBenchTabs.pages[2]!;

    mesherFolder
      .addBinding(state, "active", {
        label: "Algorithm",
        options: {
          "Don't do this to me": naive.name,
          "Classic Greedy": greedy.name,
          "Binary Greedy": binary.name,
        },
      })
      .on("change", (ev) => {
        const selected = meshers[ev.value];
        if (selected) {
          world.chunks.setMesher(selected);
        }
      });

    mesherFolder
      .addBinding(config, "renderDistance", {
        label: "Render Distance",
        min: 1,
        max: 16,
        step: 1,
      })
      .on("change", (ev) => {
        world.chunks.setConfig({
          renderDistance: ev.value,
        });
      });

    mesherFolder.addBinding(state, "avgChunkMs", {
      readonly: true,
      label: "Avg Chunk: ",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });

    const freezeBinding = cullingFolder.addBinding(
      renderSettings,
      "freezeFrustum",
      {
        label: "Freeze Frustum",
      },
    );

    this.debugInput.onPressed("toggleFreezeFrustum", () => {
      renderSettings.freezeFrustum = !renderSettings.freezeFrustum;
      freezeBinding.refresh();
    });

    folder.addButton({ title: "Remesh All" }).on("click", () => {
      world.chunks.remeshAll();
    });

    benchFolder.addButton({ title: "Benchmark All 3" }).on("click", () => {
      const n = world.chunks.benchMesher(naive);
      const g = world.chunks.benchMesher(greedy);
      const b = world.chunks.benchMesher(binary);

      const fmt = (r: typeof n) =>
        `${r.totalMs.toFixed(1)}ms | ${(r.triangles / 1000).toFixed(1)}k tris`;

      state.naiveResult = fmt(n);
      state.greedyResult = fmt(g);
      state.binaryResult = fmt(b);

      console.table(
        [n, g, b].map((r) => ({
          Mesher: r.name,
          Chunks: r.chunks,
          "Total (ms)": Number(r.totalMs.toFixed(2)),
          "Avg/Chunk (ms)": Number(r.avgMs.toFixed(3)),
          Triangles: Math.round(r.triangles),
          "VRAM (MB)": Number((r.vramBytes / 1024 / 1024).toFixed(2)),
          "Tri Reduction":
            n.triangles > 0
              ? `${((1 - r.triangles / n.triangles) * 100).toFixed(1)}%`
              : "0%",
          "CPU Speedup vs Greedy":
            r.totalMs > 0 ? `${(g.totalMs / r.totalMs).toFixed(2)}x` : "—",
        })),
      );
    });

    benchFolder.addBinding(state, "naiveResult", {
      readonly: true,
      label: "Naive",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    benchFolder.addBinding(state, "greedyResult", {
      readonly: true,
      label: "Greedy",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });
    benchFolder.addBinding(state, "binaryResult", {
      readonly: true,
      label: "Binary",
      interval: DEBUG_OVERLAY_UPDATE_INTERVAL,
    });

    this.overlay.addPlugin(() => {
      const { avgMs } = world.chunks.getMeshTiming();
      state.avgChunkMs = `${avgMs.toFixed(3)} ms`;
    });
  }

  LightingPlugin(expanded: boolean = false): void {
    const folder = this.overlay.addFolder("Lighting", expanded);

    const sunAndShadowFolder = folder.addFolder({
      title: "Sun & Shadows",
    });
    const sunAndShadowTabs = sunAndShadowFolder.addTab({
      pages: [{ title: "Sun" }, { title: "Shadows" }],
    });
    const sunFolder = sunAndShadowTabs.pages[0]!;
    const shadowFolder = sunAndShadowTabs.pages[1]!;

    sunFolder.addBinding(renderSettings, "sun", {
      label: "Sun Az & El",
      x: { min: 0, max: 360 },
      y: { min: 1, max: 89 },
    });
    sunFolder.addBinding(renderSettings, "sunIntensity", {
      label: "Sun Intensity",
      min: 0,
      max: 3,
    });
    sunFolder.addBinding(renderSettings, "sunColor", {
      label: "Sun Color",
      color: { type: "float" },
    });

    shadowFolder.addBinding(renderSettings, "shadowNormalBias", {
      label: "Shadow Bias",
      min: 0,
      max: 0.2,
    });
    shadowFolder.addBinding(renderSettings, "shadowStrength", {
      label: "Shadow Streng",
      min: 0,
      max: 1,
    });
    shadowFolder.addBinding(renderSettings, "shadowHalfExtent", {
      label: "Shadow Range",
      min: 16,
      max: 160,
    });

    const colorFolder = folder.addFolder({
      title: "Colors",
    });
    colorFolder.addBinding(renderSettings, "skyColor", {
      label: "Sky Color",
      color: { type: "float" },
    });
    colorFolder.addBinding(renderSettings, "groundColor", {
      label: "Ground Color",
      color: { type: "float" },
    });

    const ambientAndFogFolder = colorFolder.addTab({
      pages: [{ title: "Ambient" }, { title: "Fog" }],
    });
    const ambientFolder = ambientAndFogFolder.pages[0]!;
    const fogFolder = ambientAndFogFolder.pages[1]!;
    ambientFolder.addBinding(renderSettings, "ambientIntensity", {
      label: "Ambient",
      min: 0,
      max: 1.5,
    });
    ambientFolder.addBinding(renderSettings, "aoStrength", {
      label: "AO Strength",
      min: 0,
      max: 1,
    });
    fogFolder.addBinding(renderSettings, "fogStart", {
      label: "Fog Start",
      min: 10,
      max: 300,
    });
    fogFolder.addBinding(renderSettings, "fogEnd", {
      label: "Fog End",
      min: 20,
      max: 600,
    });

    folder.addButton({ title: "Reset Defaults" }).on("click", () => {
      Object.assign(renderSettings, defaultRenderSettings());
      folder.refresh();
    });
  }
}
