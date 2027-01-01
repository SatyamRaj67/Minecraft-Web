import { globalBus } from "../events/EventBus";

/** `Key:KeyW`, `Key:KeyA`, `Key:KeyS`, `Key:KeyD`, etc. */
export type ControlId = string;

const PREVENT_DEFAULT_KEYS = new Set(["Tab", "F2", "F3"]);

/**
 * Input Manager handles Inputs from different devices via polling.
 */
export class InputManager {
  private held: Set<string> = new Set();
  private justPressed: Set<string> = new Set();

  private readonly rawMouseDelta: { x: number; y: number } = { x: 0, y: 0 };
  private readonly ac = new AbortController();

  private canvas: HTMLCanvasElement;

  /**
   * Constructs the Input Manager and attaches the event listeners to the window.
   * @param canvas HTMLCanvasElement to attach the Pointer Lock API to.
   */
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.attach(this.ac.signal);
  }

  // === Pointer Lock API ===
  get isPointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  setPointerLockGuard(guard: () => boolean): void {
    this.canLockPointer = guard;
  }

  releasePointerLock(): void {
    if (this.isPointerLocked) {
      document.exitPointerLock();
    }
  }

  /**
   * Consumes the mouse delta since the last call and resets it to zero.
   * @returns { x: number; y: number } The mouse delta since the last call.
   */
  consumeMouseDelta(): { x: number; y: number } {
    const delta = { x: this.rawMouseDelta.x, y: this.rawMouseDelta.y };
    this.rawMouseDelta.x = 0;
    this.rawMouseDelta.y = 0;
    return delta;
  }

  /**  */
  endFrame(): void {
    this.justPressed.clear();
    this.rawMouseDelta.x = 0;
    this.rawMouseDelta.y = 0;
  }

  /**
   * Detaches the event listeners from the window and releases the Pointer Lock API.
   */
  destroy(): void {
    this.ac.abort();
    this.clear();
    if (this.isPointerLocked) {
      document.exitPointerLock();
    }
  }

  // === Polling API ===
  /**
   * Checks if a control is currently held.
   * @param controlId ControlId
   * @returns boolean
   */
  isHeld(controlId: ControlId): boolean {
    return this.held.has(controlId);
  }

  /**
   * One time trigger for a control.
   * @param controlId ControlId
   * @returns boolean
   */
  wasPressed(controlId: ControlId): boolean {
    return this.justPressed.has(controlId);
  }

  /**
   * Consumes a control press, so lower contexts won't see it as pressed
   * @param controlId ControlId
   */
  consumePress(controlId: ControlId): void {
    this.justPressed.delete(controlId);
  }

  //   === Debug ===
  InputSnapshot() {
    return {
      held: Array.from(this.held),
    };
  }

  //   === Private Methods ===

  private canLockPointer: () => boolean = () => true;

  private requestPointerLock(): void {
    if (this.isPointerLocked || !this.canLockPointer()) return;

    Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
  }

  private clear(): void {
    this.held.clear();
    this.justPressed.clear();
    this.rawMouseDelta.x = 0;
    this.rawMouseDelta.y = 0;
  }

  /**
   * Attaches the event listeners to the window and the canvas.
   * @param signal AbortSignal
   */
  private attach(signal: AbortSignal): void {
    // Pointer Lock Change
    document.addEventListener(
      "pointerlockchange",
      () => {
        const locked = this.isPointerLocked;
        if (!locked) this.clear();
        globalBus.emit("input:pointerLock", locked);
      },
      { signal },
    );

    // Click
    this.canvas.addEventListener("click", () => this.requestPointerLock(), {
      signal,
    });

    // Keydown
    window.addEventListener(
      "keydown",
      (e: KeyboardEvent) => {
        if (PREVENT_DEFAULT_KEYS.has(e.code)) {
          e.preventDefault();
        }

        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        ) {
          return;
        }

        const id: ControlId = `Key:${e.code}`;
        if (!e.repeat) {
          this.justPressed.add(id);
        }
        this.held.add(id);
        globalBus.emit("input:keyDown", e.code, e.repeat);
      },
      { signal },
    );

    // Keyup
    window.addEventListener(
      "keyup",
      (e: KeyboardEvent) => {
        this.held.delete(`Key:${e.code}`);
        globalBus.emit("input:keyUp", e.code);
      },
      { signal },
    );

    // Mousedown
    window.addEventListener(
      "mousedown",
      (e: MouseEvent) => {
        if (!this.isPointerLocked) return;

        const id: ControlId = `Mouse:${e.button}`;

        this.justPressed.add(id);
        this.held.add(id);
        globalBus.emit("input:mouseDown", e.button);
      },
      { signal },
    );

    // Mouseup
    window.addEventListener(
      "mouseup",
      (e: MouseEvent) => {
        const id: ControlId = `Mouse:${e.button}`;
        if (!this.held.has(id)) return;

        this.held.delete(id);
        globalBus.emit("input:mouseUp", e.button);
      },
      { signal },
    );

    // Mousemove
    window.addEventListener(
      "mousemove",
      (e: MouseEvent) => {
        if (!this.isPointerLocked) return;
        this.rawMouseDelta.x += e.movementX;
        this.rawMouseDelta.y += e.movementY;
      },
      { signal },
    );

    // Blur
    window.addEventListener(
      "blur",
      () => {
        this.clear();
      },
      { signal },
    );

    // Contextmenu
    window.addEventListener(
      "contextmenu",
      (e: MouseEvent) => {
        e.preventDefault();
      },
      { signal },
    );
  }
}
