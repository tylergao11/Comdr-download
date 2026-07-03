import type { CSSProperties, ReactNode } from "react";
import StarfieldBackground from "./StarfieldBackground";
import StatusBar from "./StatusBar";
import TitleBar from "./TitleBar";

interface Props {
  emergenceStage: number;
  onLocateNode?: (fileId: string) => void;
  graph: ReactNode;
}

export default function AppShell({
  emergenceStage,
  graph,
}: Props) {
  const emergenceStyle: CSSProperties = emergenceStage < 3
    ? {
        opacity: emergenceStage >= 2 ? 1 : emergenceStage >= 1 ? 0.3 : 0,
        transition: "opacity 600ms var(--ease-manifest)",
      }
    : {};

  return (
    <>
      <div className="app-starfield" aria-hidden="true">
        <StarfieldBackground variant="app" />
      </div>
      <div className="app-atmosphere app-atmosphere--graph" aria-hidden="true">
        <span className="app-atmosphere__arc app-atmosphere__arc--one" />
        <span className="app-atmosphere__arc app-atmosphere__arc--two" />
      </div>
      {emergenceStage >= 2 && <TitleBar />}
      <div className="app-body" style={emergenceStyle}>
        <main className="app-main">
          <div className="app-panel app-panel--graph app-panel--active">
            {emergenceStage >= 2 && graph}
          </div>
        </main>
      </div>
      {emergenceStage >= 1 && <StatusBar />}
    </>
  );
}
