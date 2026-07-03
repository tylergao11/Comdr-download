/**
 * Bridge singleton — wraps Tauri IPC so components never import @tauri-apps/api directly.
 *
 * Usage:
 *   import { getBridge } from "../bridge";
 *   const bridge = getBridge();
 *   await bridge.listen("execution-event", handler);
 */

import type { IViewBridge } from "./types";
import { BrowserBridge } from "./browser-bridge";
import { TauriBridge } from "./tauri-bridge";

let instance: IViewBridge | null = null;

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window);
}

/** Returns the singleton bridge for the current runtime. */
export function getBridge(): IViewBridge {
  if (!instance) {
    instance = isTauriRuntime() ? new TauriBridge() : new BrowserBridge();
  }
  return instance;
}

/** Destroy and recreate the bridge. */
export function resetBridge(): void {
  if (instance) {
    instance.destroy();
    instance = null;
  }
}

export type { IViewBridge } from "./types";
export type { ChatResult } from "./types";
