import { useCallback, useState } from "react";
import { useDocumentStore } from "../stores/documentStore";
import { useEventStore } from "../stores/eventStore";
import { useGraphStore } from "../stores/graphStore";
import { useSessionStore } from "../stores/sessionStore";
import { useTokenStore } from "../stores/tokenStore";
import type { AppPhase } from "../types/view";

export function useWorkspaceFlow() {
  const [phase, setPhase] = useState<AppPhase>("workspace");
  const projectPath = useSessionStore((s) => s.projectPath);
  const setProjectPath = useSessionStore((s) => s.setProjectPath);
  const resetGraph = useGraphStore((s) => s.reset);

  const resetRuntimeState = useCallback(() => {
    useEventStore.getState().clearAll();
    useTokenStore.getState().reset();
    useDocumentStore.getState().clearAll();
    useSessionStore.getState().clearAll();
    resetGraph();
  }, [resetGraph]);

  const enterWorkspace = useCallback((projectPath: string) => {
    resetRuntimeState();
    setProjectPath(projectPath);
    setPhase("ready");
  }, [resetRuntimeState, setProjectPath]);

  const changeWorkspace = useCallback(() => {
    resetRuntimeState();
    setProjectPath("");
    setPhase("workspace");
  }, [resetRuntimeState, setProjectPath]);

  return {
    phase,
    workspaceReady: phase === "ready",
    projectPath,
    enterWorkspace,
    changeWorkspace,
  };
}
