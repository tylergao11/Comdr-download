import { getBridge } from "../bridge";
import { hypergraphToGraphModel } from "./hypergraph-loader";
import { useGraphStore } from "../stores/graphStore";
import { useSessionStore } from "../stores/sessionStore";
import type { HypergraphEventData } from "../stores/eventStore";

const GRAPH_PRELOAD_IDLE_TIMEOUT_MS = 1200;

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

let graphPagePromise: Promise<typeof import("../pages/GraphPage")> | null = null;

export interface GraphPrewarmHandle {
  codeReady: Promise<void>;
  done: Promise<void>;
  cancel: () => void;
}

export function loadGraphPageModule(): Promise<typeof import("../pages/GraphPage")> {
  graphPagePromise ??= import("../pages/GraphPage");
  return graphPagePromise;
}

export function preloadGraphCode(): Promise<void> {
  return loadGraphPageModule().then(() => undefined);
}

export function scheduleGraphCodePreload(): () => void {
  const idleWindow = window as IdleWindow;
  if (idleWindow.requestIdleCallback) {
    const handle = idleWindow.requestIdleCallback(() => {
      void preloadGraphCode().catch(() => {
        console.log("[view] Graph code idle preload skipped");
      });
    }, { timeout: GRAPH_PRELOAD_IDLE_TIMEOUT_MS });
    return () => idleWindow.cancelIdleCallback?.(handle);
  }

  const handle = window.setTimeout(() => {
    void preloadGraphCode().catch(() => {
      console.log("[view] Graph code timeout preload skipped");
    });
  }, GRAPH_PRELOAD_IDLE_TIMEOUT_MS);
  return () => window.clearTimeout(handle);
}

export function startWorkspaceGraphPrewarm(projectPath: string): GraphPrewarmHandle {
  let cancelled = false;

  const isCurrent = () => (
    !cancelled &&
    useSessionStore.getState().projectPath === projectPath
  );

  const codeReady = preloadGraphCode();
  const dataReady = preloadWorkspaceSnapshot(projectPath, isCurrent);

  return {
    codeReady: codeReady.then(() => undefined),
    done: Promise.allSettled([codeReady, dataReady]).then(() => undefined),
    cancel: () => {
      cancelled = true;
    },
  };
}

async function preloadWorkspaceSnapshot(
  projectPath: string,
  isCurrent: () => boolean,
): Promise<void> {
  try {
    const snapshot = await getBridge().invoke<HypergraphEventData>("get_hypergraph_snapshot");
    if (!snapshot || snapshot.nodeCount <= 0 || !isCurrent()) return;
    const fullGraph = hypergraphToGraphModel(snapshot);
    if (!isCurrent()) return;
    const graph = useGraphStore.getState();
    graph.setLoading(true);
    graph.setSnapshotProjectPath(fullGraph.projectPath || projectPath);
    graph.setTotals(fullGraph.nodeCount, fullGraph.edgeCount);
    graph.setFullGraph(fullGraph.nodes, fullGraph.edges);
    graph.applyInitialProjection();
    graph.setLoading(false);
    graph.recomputeSelection();
  } catch {
    console.log(`[view] Graph preload skipped for workspace: ${projectPath}`);
  }
}
