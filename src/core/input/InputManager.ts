/** `Key:KeyW`, `Key:KeyA`, `Key:KeyS`, `Key:KeyD` */
export type ControlId = string;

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

    const { signal } = this.ac;
    this.attach(signal);

    document.addEventListener(
      "pointerlockchange",
      () => {
        if (document.pointerLockElement == this.canvas) return;
        Promise.resolve(this.canvas.requestPointerLock());
      },
      { signal },
    );

    canvas.addEventListener(
      "click",
      () => Promise.resolve(this.canvas.requestPointerLock()),
      { signal },
    );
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
  }

  /**
   * Detaches the event listeners from the window and releases the Pointer Lock API.
   */
  destroy(): void {
    this.detach();
  }

  // === Public API ===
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

  //   === Debug ===
  get InputSnapshot() {
    return {
      held: Array.from(this.held),
    };
  }

  //   === Private Methods ===
  /**
   * Presses a control.
   * It adds the control to the held set and will be released on the next keyup or mouseup event.
   * @param controlId ControlId
   */
  private press(controlId: ControlId): void {
    this.held.add(controlId);
  }

  /**
   * Attaches the event listeners to the window and the canvas.
   * @param signal AbortSignal
   */
  private attach(signal: AbortSignal): void {
    // Keydown
    window.addEventListener(
      "keydown",
      (e) => {
        e.preventDefault();
        if (!e.repeat) {
          this.justPressed.add(`Key:${e.code}`);
        }
        this.press(`Key:${e.code}`);
      },
      { signal },
    );

    // Keyup
    window.addEventListener(
      "keyup",
      (e) => {
        this.held.delete(`Key:${e.code}`);
      },
      { signal },
    );

    // Mousedown
    window.addEventListener(
      "mousedown",
      (e) => {
        this.justPressed.add(`Mouse:${e.button}`);
        this.press(`Mouse:${e.button}`);
      },
      { signal },
    );

    // Mouseup
    window.addEventListener(
      "mouseup",
      (e) => {
        this.held.delete(`Mouse:${e.button}`);
      },
      { signal },
    );

    // Mousemove
    window.addEventListener(
      "mousemove",
      (e) => {
        if (document.pointerLockElement !== this.canvas) return;
        this.rawMouseDelta.x += e.movementX;
        this.rawMouseDelta.y += e.movementY;
      },
      { signal },
    );

    // Blur
    window.addEventListener(
      "blur",
      () => {
        this.held.clear();
        this.justPressed.clear();
      },
      { signal },
    );

    // Contextmenu
    window.addEventListener(
      "contextmenu",
      (e) => {
        e.preventDefault();
      },
      { signal },
    );
  }

  /**
   * Detaches the event listeners from the window and releases the Pointer Lock API.
   */
  private detach(): void {
    this.ac.abort();
  }
}
