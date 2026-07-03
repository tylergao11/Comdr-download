import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { getBridge } from "../bridge";
import { HELLOWORLD_PROJECT_PATH } from "../services/helloworld-hypergraph";
import LandingActions from "./LandingActions";
import RitualBackdrop from "./RitualBackdrop";

export interface WorkspaceStatus {
  projectPath: string;
  projectName: string;
  isProject: boolean;
  bridgeInstalled: boolean;
  bridgeVersion: string;
  bridgeOnline: boolean;
  bridgeHeartbeatAgeMs: number | null;
  bridgeReady: boolean;
  cacheReady: boolean;
  cacheNodeCount: number | null;
  cacheEdgeCount: number | null;
  graphRefreshStatus: string;
  graphRefreshError: string;
  chatReady: boolean;
  message: string;
}

interface Props {
  onReady: (projectPath: string) => void;
}

const LOADING_STEPS = [
  { title: "读取 Cocos 工程证据", detail: "场景、Prefab、脚本和资源引用进入星图缓存" },
  { title: "构建节点与依赖星图", detail: "保留主链路，压缩重复叶子，生成可视关系" },
  { title: "同步可写上下文", detail: "准备 comdr-write、执行报告和 Codex 复核轨迹" },
] as const;

export default function WorkspaceGate({ onReady }: Props) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0.16);
  const [loadingStep, setLoadingStep] = useState(0);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    void getBridge().invoke<WorkspaceStatus>("get_workspace_status").catch(() => undefined);
    return () => {
      timersRef.current.forEach(window.clearTimeout);
      timersRef.current = [];
    };
  }, []);

  const enterDemo = useCallback(() => {
    if (busy) return;
    setBusy(true);
    setLoadingStep(0);
    setProgress(0.12);

    timersRef.current.forEach(window.clearTimeout);
    timersRef.current = [
      window.setTimeout(() => setProgress(0.34), 260),
      window.setTimeout(() => { setLoadingStep(1); setProgress(0.58); }, 680),
      window.setTimeout(() => { setLoadingStep(2); setProgress(0.82); }, 1280),
      window.setTimeout(() => setProgress(1), 1800),
      window.setTimeout(() => onReady(HELLOWORLD_PROJECT_PATH), 2050),
    ];
  }, [busy, onReady]);

  return (
    <section
      className={`workspace-gate workspace-gate--landing${busy ? " workspace-gate--preparing" : " workspace-gate--idle"}`}
      onClick={enterDemo}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          enterDemo();
        }
      }}
      role="button"
      tabIndex={0}
      aria-label="Enter Comdr View"
    >
      <RitualBackdrop phase="workspace" />
      <LandingActions className="landing-actions--hero" />
      <div className="workspace-gate__shell workspace-gate__brand-page">
        <div className="workspace-gate__brand">
          <span className="workspace-gate__mark">✦</span>
          <h1>Comdr</h1>
          <p>感受真实的世界</p>
        </div>

        <div className="workspace-gate__form workspace-gate__brand-form" aria-hidden="true">
          <div className="workspace-gate__input-row">
            <div
              className={`workspace-gate__progress${busy ? " workspace-gate__progress--busy" : ""}`}
              style={{ "--workspace-progress": `${Math.round((busy ? progress : 0.16) * 100)}%` } as CSSProperties}
            >
              <div className="workspace-gate__progress-text" aria-live="polite">
                <span className="workspace-gate__progress-title">
                  {busy ? LOADING_STEPS[loadingStep].title : "点击任意位置进入"}
                </span>
                {busy && (
                  <span className="workspace-gate__progress-detail">
                    {LOADING_STEPS[loadingStep].detail}
                  </span>
                )}
              </div>
              {busy && (
                <div className="workspace-gate__progress-track">
                  <span />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
