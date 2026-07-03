import WorkspaceGate from "../components/WorkspaceGate";
import type { AppPhase } from "../types/view";

interface Props {
  phase: AppPhase;
  onWorkspaceReady: (projectPath: string) => void;
}

export default function LoadingPage({
  phase,
  onWorkspaceReady,
}: Props) {
  if (phase === "workspace") {
    return <WorkspaceGate onReady={onWorkspaceReady} />;
  }

  return null;
}
