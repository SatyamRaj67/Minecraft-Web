import type { ControlId } from "./InputManager";

export type GameAction =
  // Movement
  | "moveForward"
  | "moveBack"
  | "moveLeft"
  | "moveRight"
  | "jump"
  | "descend"
  | "sprint"
  | "crouch"
  | "toggleFly"
  // Inventory
  | "breakBlock"
  | "placeBlock"
  | "slotPrev"
  | "slotNext"
  // UI & System
  | "toggleInventory"
  | "pause"
  //   Debug
  | "toggleDebug"
  | "toggleAside"
  | "toggleFreezeFrustum";

export type KeyBindings = Record<GameAction, ControlId[]>;

export const DEFAULT_KEYBINDINGS: KeyBindings = {
  moveForward: ["Key:KeyW"],
  moveBack: ["Key:KeyS"],
  moveLeft: ["Key:KeyA"],
  moveRight: ["Key:KeyD"],
  jump: ["Key:Space"],
  descend: ["Key:ShiftLeft"],
  sprint: ["Key:ControlLeft"],
  crouch: ["Key:ShiftLeft"],
  toggleFly: ["Key:KeyF"],

  breakBlock: ["Mouse:0"],
  placeBlock: ["Mouse:2"],
  slotPrev: ["Key:BracketLeft"],
  slotNext: ["Key:BracketRight"],

  toggleInventory: ["Key:KeyE"],
  pause: ["Key:Escape"],

  toggleDebug: ["Key:F3"],
  toggleAside: ["Key:KeyF2"],
  toggleFreezeFrustum: ["Key:KeyV"],
};

export class ActionMap {
  private readonly bindings: Map<GameAction, ControlId[]> = new Map();

  constructor(initial: KeyBindings = DEFAULT_KEYBINDINGS) {
    for (const [action, controls] of Object.entries(initial) as [
      GameAction,
      ControlId[],
    ][]) {
      this.bindings.set(action, [...controls]);
    }
  }

  getControls(action: GameAction): readonly ControlId[] {
    return this.bindings.get(action) ?? [];
  }

  rebind(action: GameAction, controls: ControlId[]): void {
    this.bindings.set(action, [...controls]);
  }

  reset(): void {
    for (const [action, controls] of Object.entries(DEFAULT_KEYBINDINGS) as [
      GameAction,
      ControlId[],
    ][]) {
      this.bindings.set(action, [...controls]);
    }
  }
}
