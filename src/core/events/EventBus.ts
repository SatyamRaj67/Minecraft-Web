export type Unsubscribe = () => void;

/** Add any new engine events here: `"name": (args) => void` */
export interface EngineEvents {
  // Engine
  "engine:init": () => void;
  "engine:resize": (width: number, height: number) => void;
  "engine:pause": () => void;
  "engine:resume": () => void;
  "engine:shutdown": () => void;

  // Input
  "input:keyDown": (code: string, repeat: boolean) => void;
  "input:keyUp": (code: string) => void;
  "input:mouseDown": (button: number) => void;
  "input:mouseUp": (button: number) => void;
  "input:pointerLock": (locked: boolean) => void;

  // World
  "world:blockChanged": (x: number, y: number, z: number) => void;
}

// Internal helper so you don't have to fight generic types when storing handlers
type AnyHandler = (...args: any[]) => void;

export class EventBus<Events extends { [K in keyof Events]: AnyHandler }> {
  private listeners = new Map<keyof Events, Set<AnyHandler>>();

  on<K extends keyof Events>(event: K, handler: Events[K]): Unsubscribe {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);

    return () => this.off(event, handler);
  }

  once<K extends keyof Events>(event: K, handler: Events[K]): Unsubscribe {
    const wrapper = ((...args: Parameters<Events[K]>) => {
      this.off(event, wrapper);
      (handler as AnyHandler)(...args);
    }) as Events[K];

    return this.on(event, wrapper);
  }

  off<K extends keyof Events>(event: K, handler: Events[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) {
      this.listeners.delete(event);
    }
  }

  emit<K extends keyof Events>(event: K, ...args: Parameters<Events[K]>): void {
    const set = this.listeners.get(event);
    if (!set) return;

    for (const handler of set) {
      handler(...args);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

export const globalBus = new EventBus<EngineEvents>();
