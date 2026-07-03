/**
 * WorkerBridge — typed communication layer between main thread and simulation worker.
 */
import type { GraphNode, GraphEdge } from "../stores/graphStore";

export interface PositionUpdate {
  /** Float32Array of [x0,y0, x1,y1, ...] — owned by caller after receipt */
  data: Float32Array;
}

export type WorkerCommand =
  | { type: "build"; nodes: GraphNode[]; edges: GraphEdge[]; width: number; height: number; hiddenKindIds: string[] }
  | { type: "stop" }
  | { type: "recenter"; width: number; height: number };

export type WorkerEvent =
  | { type: "positions"; data: Float32Array }
  | { type: "stable" }
  | { type: "error"; message: string };

export type WorkerEventCallback = (event: WorkerEvent) => void;

export class WorkerBridge {
  private worker: Worker | null = null;
  private callbacks: Set<WorkerEventCallback> = new Set();
  private _positions: any = new Float32Array(0);
  private _stable = false;

  get positions(): Float32Array { return this._positions as Float32Array; }
  get stable(): boolean { return this._stable; }

  start(): void {
    if (this.worker) return;
    // Vite worker syntax — URL import works with Vite bundler
    this.worker = new Worker(
      new URL("./simulation-worker.ts", import.meta.url),
      { type: "module" }
    );
    this.worker.onmessage = (e: MessageEvent) => {
      const msg = e.data as WorkerEvent;
      if (msg.type === "positions") {
        this._positions = msg.data;
        this._stable = false;
      } else if (msg.type === "stable") {
        this._stable = true;
      }
      for (const cb of this.callbacks) cb(msg);
    };
    this.worker.onerror = (err) => {
      for (const cb of this.callbacks) cb({ type: "error", message: err.message });
    };
  }

  build(nodes: GraphNode[], edges: GraphEdge[], width: number, height: number, hiddenKindIds: string[]): void {
    if (!this.worker) {
      console.error("[WorkerBridge] build() called but worker is null — simulation cannot start. Call start() first.");
      return;
    }
    this._stable = false;
    this.post({ type: "build", nodes, edges, width, height, hiddenKindIds });
  }

  stop(): void {
    this.post({ type: "stop" });
    this.worker?.terminate();
    this.worker = null;
  }

  recenter(width: number, height: number): void {
    this.post({ type: "recenter", width, height });
  }

  onEvent(cb: WorkerEventCallback): () => void {
    this.callbacks.add(cb);
    return () => { this.callbacks.delete(cb); };
  }

  private post(cmd: WorkerCommand): void {
    if (!this.worker) {
      console.error("[WorkerBridge] post() called but worker is null — dropping command:", cmd.type);
      return;
    }
    try {
      this.worker.postMessage(cmd);
    } catch (err: any) {
      console.error("[WorkerBridge] postMessage failed for", cmd.type, "—", err?.message ?? String(err));
      for (const cb of this.callbacks) cb({ type: "error", message: `postMessage failed: ${err?.message ?? String(err)}` });
    }
  }
}

/** Singleton bridge — one worker for the app lifetime */
export const workerBridge = new WorkerBridge();
