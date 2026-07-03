import { useCallback, useEffect, useRef, useState } from "react";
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

const COPY_FADE_MS = 720;
const LOADING_TIMING_MS = {
  resolve: 1150,
  cache: 2300,
  ready: 3500,
};

function LoadingCopy({ step }: { step: number }) {
  const nextIdRef = useRef(0);
  const [items, setItems] = useState([{ id: 0, step, exiting: false }]);

  useEffect(() => {
    setItems((prev) => {
      const active = prev.find((item) => !item.exiting);
      if (active?.step === step) return prev;
      const nextId = nextIdRef.current + 1;
      nextIdRef.current = nextId;
      return [
        ...prev.map((item) => ({ ...item, exiting: true })),
        { id: nextId, step, exiting: false },
      ];
    });

    const timer = window.setTimeout(() => {
      setItems((prev) => prev.filter((item) => !item.exiting));
    }, COPY_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [step]);

  return (
    <div className="workspace-gate__progress-copy">
      {items.map((item) => (
        <div
          key={item.id}
          className={`workspace-gate__progress-copy-item${item.exiting ? " workspace-gate__progress-copy-item--exit" : ""}`}
          aria-hidden={item.exiting}
        >
          <span className="workspace-gate__progress-title">
            {LOADING_STEPS[item.step].title}
          </span>
          <span className="workspace-gate__progress-detail">
            {LOADING_STEPS[item.step].detail}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function WorkspaceGate({ onReady }: Props) {
  const [busy, setBusy] = useState(false);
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

    timersRef.current.forEach(window.clearTimeout);
    timersRef.current = [
      window.setTimeout(() => setLoadingStep(1), LOADING_TIMING_MS.resolve),
      window.setTimeout(() => setLoadingStep(2), LOADING_TIMING_MS.cache),
      window.setTimeout(() => onReady(HELLOWORLD_PROJECT_PATH), LOADING_TIMING_MS.ready),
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
            >
              <div className="workspace-gate__progress-text" aria-live="polite">
                {busy ? (
                  <LoadingCopy step={loadingStep} />
                ) : (
                  <span className="workspace-gate__fingerprint" aria-hidden="true">
                    <svg viewBox="0 0 72 72" focusable="false">
                      <path d="M21 37c0-9 6-16 15-16s15 7 15 16" />
                      <path d="M27 39c0-6 4-11 9-11s9 5 9 11" />
                      <path d="M33 41c0-3 1-6 3-6s3 3 3 6" />
                      <path d="M18 31c2-10 9-17 18-17 10 0 18 7 20 17" />
                      <path d="M16 42c2 4 5 7 9 9" />
                      <path d="M56 42c-2 5-6 9-11 11" />
                      <path d="M25 45c3 6 8 9 15 9" />
                      <path d="M31 47c1 3 3 5 6 6" />
                    </svg>
                    <i />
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
