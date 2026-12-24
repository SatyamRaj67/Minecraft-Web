import type { WorkerRequest, WorkerResponse } from "./workerProtocol";

interface WorkerSlot {
  worker: Worker;
  inFlight: number;
}

export class WorldWorkerPool {
  private readonly slots: WorkerSlot[] = [];
  private readonly completed: WorkerResponse[] = [];
  private readonly maxInFlight: number;
  private inFlight = 0;

  constructor(
    workerCount = Math.min(
      4,
      Math.max(1, (navigator.hardwareConcurrency ?? 4) - 2),
    ),
  ) {
    this.maxInFlight = workerCount * 2;

    for (let i = 0; i < workerCount; i++) {
      const worker = new Worker(new URL("./world.worker.ts", import.meta.url), {
        type: "module",
      });

      const slot: WorkerSlot = { worker, inFlight: 0 };

      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        slot.inFlight--;
        this.inFlight--;
        this.completed.push(event.data);
      };

      this.slots.push(slot);
    }
  }

  get availableCapacity(): number {
    return Math.max(0, this.maxInFlight - this.inFlight);
  }

  get inFlightCount(): number {
    return this.inFlight;
  }

  dispatch(request: WorkerRequest, transfer: Transferable[] = []): boolean {
    if (this.inFlight >= this.maxInFlight) return false;

    let worker = this.slots[0]!;
    for (let i = 1; i < this.slots.length; i++) {
      if (this.slots[i]!.inFlight < worker.inFlight) {
        worker = this.slots[i]!;
      }
    }

    worker.inFlight++;
    this.inFlight++;
    worker.worker.postMessage(request, transfer);
    return true;
  }

  /**
   * Drains the list of completed worker responses.
   * Allows for deterministic processing of completed responses in the main thread.
   * @returns WorkerResponse's list
   */
  drainCompleted(): WorkerResponse[] {
    if (this.completed.length === 0) return [];
    return this.completed.splice(0, this.completed.length);
  }

  destroy(): void {
    for (const slot of this.slots) {
      slot.worker.terminate();
    }
    this.slots.length = 0;
    this.completed.length = 0;
    this.inFlight = 0;
  }
}
