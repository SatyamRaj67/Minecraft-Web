import type { Unsubscribe } from "../events/EventBus";
import { ActionMap, type GameAction } from "./ActionMap";
import type { InputManager } from "./InputManager";

export type PointerLockPolicy = "require" | "release" | "inherit";

export interface InputContextOptions {
  name: string;
  priority: number;
  blocksLower: boolean;
  pointerLock?: PointerLockPolicy;
  enabled?: boolean;
}

interface ActionListener {
  action: GameAction;
  handler: () => void;
  consume: boolean;
}

export class InputContext {
  readonly name: string;
  readonly priority: number;
  readonly blocksLower: boolean;
  readonly pointerLock: PointerLockPolicy;

  _enabled: boolean;
  _order: number;
  readonly _listeners: Set<ActionListener> = new Set();

  private readonly router: InputRouter;

  constructor(
    router: InputRouter,
    options: InputContextOptions,
    order: number,
  ) {
    this.router = router;
    this.name = options.name;
    this.priority = options.priority;
    this.blocksLower = options.blocksLower;
    this.pointerLock = options.pointerLock ?? "inherit";
    this._enabled = options.enabled ?? true;
    this._order = order;
  }

  get enabled(): boolean {
    return this._enabled;
  }

  get isActive(): boolean {
    return this.router.isContextActive(this);
  }

  setEnabled(enabled: boolean): void {
    this.router.setContextEnabled(this, enabled);
  }

  //   === Polling API ===
  isHeld(action: GameAction): boolean {
    return this.isActive && this.router.isActionHeld(action);
  }

  wasPressed(action: GameAction): boolean {
    return this.isActive && this.router.wasActionPressed(action);
  }

  consume(action: GameAction): boolean {
    if (!this.wasPressed(action)) return false;
    this.router.consumeAction(action);
    return true;
  }

  getAxis(negativeAction: GameAction, positiveAction: GameAction): number {
    const negative = this.isHeld(negativeAction) ? -1 : 0;
    const positive = this.isHeld(positiveAction) ? 1 : 0;
    return negative + positive;
  }

  consumeMouseDelta(): { x: number; y: number } {
    if (!this.isActive) return { x: 0, y: 0 };
    return this.router.consumeMouseDelta();
  }

  //   === Event API ===
  onPressed(
    action: GameAction,
    handler: () => void,
    consume = true,
  ): Unsubscribe {
    const entry: ActionListener = { action, handler, consume };
    this._listeners.add(entry);
    return () => {
      this._listeners.delete(entry);
    };
  }
}

export class InputRouter {
  private readonly raw: InputManager;
  readonly actions: ActionMap;

  private readonly contexts: InputContext[] = [];
  private nextOrder = 0;

  constructor(raw: InputManager, actions: ActionMap = new ActionMap()) {
    this.raw = raw;
    this.actions = actions;

    this.raw.setPointerLockGuard(() => this.allowPointerLock());
  }

  createContext(options: InputContextOptions): InputContext {
    const context = new InputContext(this, options, this.nextOrder++);
    this.contexts.push(context);
    this.sortContexts();

    if (context._enabled && context.pointerLock === "release") {
      this.raw.releasePointerLock();
    }

    return context;
  }

  removeContext(context: InputContext): void {
    const index = this.contexts.indexOf(context);
    if (index !== -1) {
      this.contexts.splice(index, 1);
    }
  }

  setContextEnabled(context: InputContext, enabled: boolean): void {
    if (context._enabled === enabled) return;

    context._enabled = enabled;
    if (enabled) {
      context._order = this.nextOrder++;
      this.sortContexts();

      if (context.pointerLock === "release") {
        this.raw.releasePointerLock();
      }
    }
  }

  isContextActive(target: InputContext): boolean {
    if (!target._enabled) return false;
    if (target.pointerLock === "require" && !this.raw.isPointerLocked)
      return false;

    for (const ctx of this.contexts) {
      if (ctx === target) return true;
      if (ctx._enabled && ctx.blocksLower) return false;
    }

    return false;
  }

  dispatch(): void {
    for (const ctx of [...this.contexts]) {
      if (ctx._listeners.size === 0 || !this.isContextActive(ctx)) continue;

      for (const listener of [...ctx._listeners]) {
        if (!this.wasActionPressed(listener.action)) continue;
        if (listener.consume) this.consumeAction(listener.action);
        listener.handler();
      }
    }
  }

  //   === Polling API ===
  isActionHeld(action: GameAction): boolean {
    for (const id of this.actions.getControls(action)) {
      if (this.raw.isHeld(id)) return true;
    }
    return false;
  }

  wasActionPressed(action: GameAction): boolean {
    for (const id of this.actions.getControls(action)) {
      if (this.raw.wasPressed(id)) return true;
    }
    return false;
  }

  consumeAction(action: GameAction): void {
    for (const id of this.actions.getControls(action)) {
      this.raw.consumePress(id);
    }
  }

  consumeMouseDelta(): { x: number; y: number } {
    return this.raw.consumeMouseDelta();
  }

  //   === Private Helpers ===
  private allowPointerLock(): boolean {
    for (const ctx of this.contexts) {
      if (!ctx._enabled || ctx.pointerLock === "inherit") continue;
      return ctx.pointerLock === "require";
    }
    return false;
  }

  private sortContexts(): void {
    this.contexts.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b._order - a._order;
    });
  }
}
