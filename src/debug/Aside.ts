import type { InputManager } from "../core/input/InputManager";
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
  private inputManager: InputManager;

  constructor(
    parentElement: HTMLElement,
    inputManager: InputManager,
    device: GPUDevice,
    format: GPUTextureFormat,
  ) {
    this.parentElement = parentElement;
    this.inputManager = inputManager;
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

    // Just for debugging
    this.swap(5)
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

  /**
   * Runs every frame
   * !THIS WILL ALSO HAVE SOME RENDERING SHIT
   */
  update(): void {
    if (this.inputManager.wasPressed("Key:F2")) this.toggle();

    for (let i = 1; i < this.screens.length; i++) {
      if (this.inputManager.wasPressed(`Key:Digit${i}`)) this.swap(i);
    }
  }

  // === Private Helpers ===
  private syncLabels(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const screen = this.screens[i + 1]!;
      this.slots[i]!.labelEl.textContent = `${screen.label}`;
    }
  }
}
