/**
 * TauriBridge — real IPC implementation.
 * Wraps @tauri-apps/api so no other module imports it directly.
 */

import type { IViewBridge, EventHandler, Unlisten } from "./types";
import type { ExecutionEvent } from "../stores/eventStore";

export class TauriBridge implements IViewBridge {
  private unlisteners: Unlisten[] = [];

  async listen(_channel: "execution-event", handler: EventHandler): Promise<Unlisten> {
    const { listen } = await import("@tauri-apps/api/event");

    const unlisten = await listen<Record<string, unknown>>("execution-event", (payload) => {
      const raw = payload.payload;
      if (!raw || typeof raw !== 'object' || !('kind' in (raw as object))) return;
      const data = raw as Record<string, unknown>;
      if (typeof data.kind !== 'string' || data.kind.length === 0) return;
      handler(data as unknown as ExecutionEvent);
    });

    const wrapped: Unlisten = () => { unlisten(); };
    this.unlisteners.push(wrapped);
    return wrapped;
  }

  async invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<T>(command, args);
  }

  async minimizeWindow(): Promise<void> {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().minimize();
  }

  async closeWindow(): Promise<void> {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  }

  destroy(): void {
    for (const u of this.unlisteners) {
      try { u(); } catch { /* ignore */ }
    }
    this.unlisteners = [];
  }
}
