import snapshotUrl from "../data/helloworld-hypergraph-snapshot.json?url";
import type { WorkspaceStatus } from "../components/WorkspaceGate";
import type { ExecutionEvent, HypergraphEventData } from "../stores/eventStore";

export const HELLOWORLD_PROJECT_PATH = "comdr-demo://workspace";

let snapshotPromise: Promise<HypergraphEventData> | null = null;

export function getHelloWorldHypergraphSnapshot(): Promise<HypergraphEventData> {
  snapshotPromise ??= fetch(snapshotUrl).then(async (response) => {
    if (!response.ok) {
      throw new Error(`Load HelloWorld hypergraph failed: ${response.status}`);
    }
    return (await response.json()) as HypergraphEventData;
  });
  return snapshotPromise;
}

export async function getHelloWorldWorkspaceStatus(): Promise<WorkspaceStatus> {
  const snapshot = await getHelloWorldHypergraphSnapshot();
  return {
    projectPath: HELLOWORLD_PROJECT_PATH,
    projectName: "Cocos Demo",
    isProject: true,
    bridgeInstalled: true,
    bridgeVersion: "browser",
    bridgeOnline: true,
    bridgeHeartbeatAgeMs: 0,
    bridgeReady: true,
    cacheReady: true,
    cacheNodeCount: snapshot.nodeCount,
    cacheEdgeCount: snapshot.edgeCount,
    graphRefreshStatus: "fresh",
    graphRefreshError: "",
    chatReady: true,
    message: `Cocos demo graph: ${snapshot.nodeCount} nodes / ${snapshot.edgeCount} edges`,
  };
}

export function helloWorldExecutionEvents(snapshot: HypergraphEventData): ExecutionEvent[] {
  const timestamp = new Date().toISOString();

  return [
    {
      schema: "Comdr.execution-event.v1",
      seq: 1,
      kind: "session-start",
      round: 1,
      message: "加载演示 Cocos graph",
      timestamp,
    },
    {
      schema: "Comdr.execution-event.v1",
      seq: 2,
      kind: "hypergraph-sync",
      round: 1,
      timestamp,
      hypergraph: snapshot,
    },
    {
      schema: "Comdr.execution-event.v1",
      seq: 3,
      kind: "session-done",
      round: 1,
      status: "completed",
      timestamp,
    },
  ];
}
