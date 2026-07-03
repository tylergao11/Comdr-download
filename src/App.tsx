import { Suspense, lazy, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import AppShell from "./components/AppShell";
import { useEmergenceFlow } from "./hooks/useEmergenceFlow";
import { useFileWatcher } from "./hooks/useFileWatcher";
import { useWorkspaceFlow } from "./hooks/useWorkspaceFlow";
import LoadingPage from "./pages/LoadingPage";
import { panToSelectedGraphNode, selectGraphNodeByExternalId } from "./services/graph-navigation";
import {
  loadGraphPageModule,
  scheduleGraphCodePreload,
  startWorkspaceGraphPrewarm,
  type GraphPrewarmHandle,
} from "./services/graph-preload";
import { useGraphStore } from "./stores/graphStore";

const GraphPage = lazy(loadGraphPageModule);

export default function App() {
  const [graphCodeReady, setGraphCodeReady] = useState(false);
  const [launchingProjectPath, setLaunchingProjectPath] = useState("");
  const graphPrewarmRef = useRef<GraphPrewarmHandle | null>(null);
  const loading = useGraphStore((s) => s.isLoading);
  const loadedNodes = useGraphStore((s) => s.loadedCount);
  const totalNodes = useGraphStore((s) => s.totalNodeCount);
  const dataReady = !loading && totalNodes > 0;

  const workspace = useWorkspaceFlow();

  const emergence = useEmergenceFlow({
    enabled: workspace.workspaceReady,
    dataReady,
  });

  useFileWatcher(workspace.workspaceReady, workspace.projectPath);

  useEffect(() => scheduleGraphCodePreload(), []);

  const enterWorkspace = useCallback((projectPath: string) => {
    graphPrewarmRef.current?.cancel();
    setGraphCodeReady(false);
    setLaunchingProjectPath(projectPath);
    emergence.reset();
    workspace.enterWorkspace(projectPath);
    const handle = startWorkspaceGraphPrewarm(projectPath);
    graphPrewarmRef.current = handle;
    handle.codeReady
      .catch(() => undefined)
      .then(() => {
        if (graphPrewarmRef.current === handle) setGraphCodeReady(true);
      });
    handle.done
      .catch(() => undefined)
      .then(() => {
        if (graphPrewarmRef.current === handle) setLaunchingProjectPath("");
      });
  }, [emergence, workspace]);

  const locateNodeInGraph = useCallback((fileId: string) => {
    const nodeId = selectGraphNodeByExternalId(fileId);
    if (!nodeId) return;
    panToSelectedGraphNode(nodeId);
  }, []);

  const stage = workspace.workspaceReady ? emergence.stage : 0;
  const showLaunchProgress = workspace.workspaceReady && Boolean(launchingProjectPath || !dataReady || !graphCodeReady || stage < 2);
  const launchProgress = graphCodeReady
    ? dataReady
      ? stage >= 2 ? 0.96 : 0.88
      : totalNodes > 0 ? 0.74 : 0.62
    : 0.48;
  const launchLabel = !graphCodeReady
    ? "装载星图渲染器"
    : !dataReady
      ? "同步星图缓存"
      : "推入初始视野";
  const launchDetail = totalNodes > 0
    ? `${loadedNodes}/${totalNodes} 颗星已准备`
    : "准备 Cocos 工程证据";

  return (
    <div className="app-root" style={stage < 1 ? { background: "#000000" } : {}}>
      {!workspace.workspaceReady && (
        <LoadingPage
          phase={workspace.phase}
          onWorkspaceReady={enterWorkspace}
        />
      )}

      {workspace.workspaceReady && (
        <AppShell
          emergenceStage={stage}
          onLocateNode={locateNodeInGraph}
          graph={
            <Suspense fallback={null}>
              <GraphPage mounted={stage >= 2} />
            </Suspense>
          }
        />
      )}

      {showLaunchProgress && (
        <div className="launch-progress" style={{ "--launch-progress": `${(launchProgress * 100).toFixed(2)}%` } as CSSProperties}>
          <div className="launch-progress__mark">✦</div>
          <div className="launch-progress__text">
            <span>{launchLabel}</span>
            <span>{launchDetail}</span>
          </div>
          <div className="launch-progress__track">
            <span />
          </div>
        </div>
      )}
    </div>
  );
}
