import { globalBus } from "../core/events/EventBus";
import { DebugMode } from "../renderer/Constants";
import { Logger } from "./Logger";

interface DebugScreen {
  label: string;
  mode: number;
}

interface Slot {
  labelEl: HTMLLabelElement;
  ctx: GPUCanvasContext;
}

const DEFAULT_SCREENS: DebugScreen[] = [
  { label: "Albedo", mode: DebugMode.ALBEDO },
  { label: "Depth", mode: DebugMode.DEPTH },
  { label: "Wireframe", mode: DebugMode.WIREFRAME },
  { label: "Normal", mode: DebugMode.NORMAL },
  { label: "AO", mode: DebugMode.AO },
  { label: "Lit", mode: DebugMode.LIT },
  { label: "Shadow", mode: DebugMode.SHADOW },
];

export class Aside {
  readonly PREVIEW_W = 180; //px
  readonly PREVIEW_H = 100; //px

  private screens: DebugScreen[] = [...DEFAULT_SCREENS];
  private slots: Slot[] = [];

  private parentElement: HTMLElement;
  private asideWidth = 200; //px
  private ulElement: HTMLUListElement;

  constructor(
    parentElement: HTMLElement,
    device: GPUDevice,
    format: GPUTextureFormat,
  ) {
    this.parentElement = parentElement;
    document.documentElement.style.setProperty(
      "--aside-width",
      `${this.asideWidth}px`,
    );

    this.ulElement =
      parentElement.querySelector("ul") ||
      parentElement.appendChild(document.createElement("ul"));

    const fragment = document.createDocumentFragment();
    for (let i = 1; i < this.screens.length; i++) {
      const li = document.createElement("li");
      const label = document.createElement("label");
      const canvas = document.createElement("canvas");
      canvas.width = this.PREVIEW_W;
      canvas.height = this.PREVIEW_H;

      const ctx = canvas.getContext("webgpu");
      if (!ctx) continue;
      ctx.configure({ device, format });

      this.slots.push({ labelEl: label, ctx });

      li.append(label, canvas);
      fragment.appendChild(li);
    }
    this.ulElement.appendChild(fragment);
    this.syncLabels();

    globalBus.on("input:keyDown", (code, repeat) => {
      if (!repeat && code == "F2") this.toggle;

      if (!repeat && code == "Digit0") this.swap(0);
      if (!repeat && code == "Digit1") this.swap(1);
      if (!repeat && code == "Digit2") this.swap(2);
      if (!repeat && code == "Digit3") this.swap(3);
      if (!repeat && code == "Digit4") this.swap(4);
      if (!repeat && code == "Digit5") this.swap(5);
      if (!repeat && code == "Digit6") this.swap(6);
      if (!repeat && code == "Digit7") this.swap(7);
      if (!repeat && code == "Digit8") this.swap(8);
      if (!repeat && code == "Digit9") this.swap(9);
    });

    // Just for debugging
    this.swap(5);
  }

  /**
   * Returns if the aside is active.
   */
  get isActive(): boolean {
    return this.parentElement.style.display !== "none";
  }

  get activeMode(): number {
    return this.screens[0]?.mode ?? 0;
  }

  get allModes(): number[] {
    return this.screens.map((s) => s.mode);
  }

  get previewSlots(): Array<{
    ctx: GPUCanvasContext;
    mode: number;
    label: String;
  }> {
    return this.slots.map((slot, index) => ({
      ctx: slot.ctx,
      mode: this.screens[index + 1]?.mode ?? 0,
      label: this.screens[index + 1]?.label ?? "Unnamed",
    }));
  }

  /**
   * Toggles the visibility of the aside panel.
   */
  toggle(): void {
    if (this.isActive) {
      this.parentElement.style.display = "none";
      document.documentElement.style.setProperty("--aside-width", `0px`);
    } else {
      this.parentElement.style.display = "flex";
      document.documentElement.style.setProperty(
        "--aside-width",
        `${this.asideWidth}px`,
      );
    }
  }

  /**
   * Swaps the screens of the aside panel.
   * @param index1 Index of first screen
   * @param index2 Index of second screen [Default: Main Screen]
   */
  swap(index1: number, index2: number = 0): void {
    if (!this.screens[index1] || !this.screens[index2]) return;
    [this.screens[index1], this.screens[index2]] = [
      this.screens[index2],
      this.screens[index1],
    ];
    this.syncLabels();
    Logger.info(
      "Current Screens",
      this.screens.map((s) => s.label),
    );
  }

  destroy(): void {
    this.ulElement.remove();
  }

  // === Private Helpers ===
  private syncLabels(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const screen = this.screens[i + 1]!;
      this.slots[i]!.labelEl.textContent = `${screen.label}`;
    }
  }
}
