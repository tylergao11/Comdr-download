import type { EventHandler, IViewBridge, Unlisten } from "./types";
import {
  HELLOWORLD_PROJECT_PATH,
  getHelloWorldHypergraphSnapshot,
  getHelloWorldWorkspaceStatus,
  helloWorldExecutionEvents,
} from "../services/helloworld-hypergraph";

export class BrowserBridge implements IViewBridge {
  private timers: number[] = [];

  async listen(channel: "execution-event", handler: EventHandler): Promise<Unlisten> {
    if (channel !== "execution-event") return () => undefined;

    const delays = [120, 320, 680, 960];
    const snapshot = await getHelloWorldHypergraphSnapshot();
    const events = helloWorldExecutionEvents(snapshot);
    for (let i = 0; i < events.length; i++) {
      const timer = window.setTimeout(() => handler(events[i]), delays[i] ?? 2500);
      this.timers.push(timer);
    }

    return () => {
      for (const timer of this.timers) window.clearTimeout(timer);
      this.timers = [];
    };
  }

  async invoke<T = unknown>(command: string): Promise<T> {
    switch (command) {
      case "get_workspace_status":
      case "set_workspace_path":
      case "install_bridge":
      case "prewarm_graph_cache":
        return await getHelloWorldWorkspaceStatus() as T;
      case "get_project_path":
        return HELLOWORLD_PROJECT_PATH as T;
      case "get_hypergraph_snapshot":
        return await getHelloWorldHypergraphSnapshot() as T;
      default:
        return undefined as T;
    }
  }

  async minimizeWindow(): Promise<void> {
    return undefined;
  }

  async closeWindow(): Promise<void> {
    return undefined;
  }

  destroy(): void {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers = [];
  }
}
