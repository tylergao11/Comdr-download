/**
 * Bridge abstraction types.
 * Decouples the view from the Tauri runtime so components and hooks
 * never import @tauri-apps/api directly.
 */

import type { ExecutionEvent, HypergraphEventData } from "../stores/eventStore";

/** Unsubscribe function returned by bridge.listen() */
export type Unlisten = () => void;

/** Handler for execution events from the engine */
export type EventHandler = (event: ExecutionEvent) => void;

/** Result from send_chat Tauri command */
export interface ChatResult {
  ok: boolean;
  status?: string;
  round?: number;
  error?: string;
}

/** Tauri IPC bridge interface. */
export interface IViewBridge {
  /** Listen for execution events. Returns an unsubscribe function. */
  listen(channel: "execution-event", handler: EventHandler): Promise<Unlisten>;

  /** Invoke a Tauri command. */
  invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T>;

  /** Minimize the current Tauri window. */
  minimizeWindow(): Promise<void>;

  /** Close the current Tauri window. */
  closeWindow(): Promise<void>;

  /** Clean up all listeners. */
  destroy(): void;
}

/** Re-export commonly used types through the bridge */
export type { ExecutionEvent, HypergraphEventData };
