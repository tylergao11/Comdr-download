import { create } from "zustand";

export type SessionStatus = "idle" | "running" | "error" | "completed";
export type AgentStatus = "green" | "yellow" | "red";

interface SessionState {
  sessionStatus: SessionStatus;
  activeRound: number;
  currentInput: string;
  operationDesc: string;
  lastUpdateTime: number | null;
  projectPath: string;
  hasRecentError: boolean;

  // Actions
  setSessionStatus: (status: SessionStatus) => void;
  setActiveRound: (round: number) => void;
  setCurrentInput: (text: string) => void;
  setOperationDesc: (desc: string) => void;
  setLastUpdateTime: (time: number) => void;
  setProjectPath: (path: string) => void;
  setHasRecentError: (v: boolean) => void;

  /** 新 session 开始（由 useFileWatcher 在 session-start 事件时调用） */
  startSession: (seq: number) => void;
  /** 清空全部 session 数据（不含 projectPath） */
  clearAll: () => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  sessionStatus: "idle",
  activeRound: 0,
  currentInput: "",
  operationDesc: "",
  lastUpdateTime: null,
  projectPath: "",
  hasRecentError: false,

  setSessionStatus: (sessionStatus) => set({ sessionStatus }),
  setActiveRound: (activeRound) => set({ activeRound }),
  setCurrentInput: (currentInput) => set({ currentInput }),
  setOperationDesc: (operationDesc) => set({ operationDesc }),
  setLastUpdateTime: (lastUpdateTime) => set({ lastUpdateTime }),
  setProjectPath: (projectPath) => set({ projectPath }),
  setHasRecentError: (hasRecentError) => set({ hasRecentError }),

  startSession: () => set({ hasRecentError: false }),

  clearAll: () =>
    set({
      sessionStatus: "idle",
      activeRound: 0,
      currentInput: "",
      operationDesc: "",
      lastUpdateTime: null,
      hasRecentError: false,
    }),
}));

export function agentStatus(
  sessionStatus: SessionStatus,
  hasRecentError: boolean,
): AgentStatus {
  if (sessionStatus === "error") return "red";
  if (hasRecentError) return "yellow";
  if (sessionStatus === "running") return "green";
  return "green";
}
