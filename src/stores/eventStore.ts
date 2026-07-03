import { create } from "zustand";

let _truncationWarned = false;
const MAX_EVENTS = 500;

// ⚠️ engine/src/types.ts 的 ExecutionEvent + HypergraphEventData 是真相源。
// View 是独立 Tauri 前端，此处为镜像定义。修改字段时必须两边同步。
export interface HypergraphEventData {
  /** Cache metadata. Engine events may omit it; project cache snapshots carry it. */
  schema?: string;
  projectHash?: string;
  projectPath?: string;
  nodes: Array<{
    id: string;
    label: string;
    kind: string;
    namespace: string;
    originId: string;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    kind: string;
    props?: Record<string, unknown>;
  }>;
  nodeCount: number;
  edgeCount: number;
  builtAt: string;
}

export interface ViewFocusPacket {
  focusNodeIds: string[];
  focusEdgeIds: string[];
  dimNodeIds?: string[];
  collapsedBuckets: Array<{
    key: string;
    label: string;
    count: number;
    representativeNodeIds: string[];
  }>;
  lanes: Array<{
    key: string;
    label: string;
    nodeIds: string[];
    edgeIds: string[];
  }>;
}

export interface DocTreeEventData {
  docId: string; docKind: string; docPath: string;
  tree: import("./documentStore").SerializedCompiledNode | null;
  nodeCount: number;
  isSwitch: boolean;
  oldDocId?: string;
}

export interface DocDiffEventData {
  docId: string; round: number;
  entries: import("./documentStore").DiffEntryStructured[];
}

export interface DocRetrieveEventData {
  docId: string; round: number;
  text: string;
  accumulated: string;
}

export interface NoteEntry {
  kind: "guess" | "warn";
  text: string;
}

export interface ExecutionEvent {
  schema: "Comdr.execution-event.v1";
  seq: number;
  kind: "session-start" | "session-done" | "session-error" | "round-start" | "command-executed" | "hypergraph-sync" | "token-update" | "doc-tree" | "doc-diff" | "doc-retrieve";
  round: number;
  index?: number;
  command?: { type: string; [key: string]: unknown };
  result?: { ok: boolean; type?: string; error?: string; errorCode?: string; data?: unknown };
  elapsedMs?: number;
  totalRounds?: number;
  status?: "completed" | "max_rounds" | "cancelled" | "error" | "blocked";
  error?: string;
  message?: string;
  /** 星图全量快照（hypergraph-sync 事件时填充） */
  hypergraph?: HypergraphEventData;
  /** Session 累计 token 用量（round-start 事件携带） */
  usage?: {
    promptTokens: number;
    completionTokens: number;
    cacheHitTokens: number;
    cacheMissTokens: number;
  };
  /** Commander retrieve 引用的节点 ID（command-executed 事件携带） */
  referencedNodeIds?: string[];
  /** GraphAnswerPacket.view — View 聚焦指令，不在前端重算语义。 */
  viewFocus?: ViewFocusPacket;
  /** note 事件的笔记数据（engine 镜像字段） */
  notes?: NoteEntry[];
  /** Gateway-owned execution evidence for Codex/View. */
  executionReport?: Record<string, unknown>;
  timestamp: string;
  /** 文档树快照（doc-tree 事件） */
  docTree?: DocTreeEventData;
  /** 增量变更条目（doc-diff 事件） */
  docDiff?: DocDiffEventData;
  /** 检索结果追加（doc-retrieve 事件） */
  docRetrieve?: DocRetrieveEventData;
}

interface EventState {
  events: ExecutionEvent[];
  isStreaming: boolean;
  collapsedEventIds: Set<number>;
  errors: ExecutionEvent[];

  appendEvent: (event: ExecutionEvent) => void;
  appendEvents: (events: ExecutionEvent[]) => void;
  setStreaming: (v: boolean) => void;
  toggleCollapse: (seq: number) => void;
  clearAll: () => void;
}

export const useEventStore = create<EventState>((set) => ({
  events: [],
  isStreaming: false,
  collapsedEventIds: new Set(),
  errors: [],

  appendEvent: (event) =>
    set((state) => {
      const events = [...state.events, event].slice(-MAX_EVENTS);
      if (!_truncationWarned && state.events.length >= MAX_EVENTS) {
        _truncationWarned = true;
        console.warn(`[view] Event buffer full (${MAX_EVENTS}), dropping oldest events`);
      }
      const errors = event.kind === "session-error"
        ? [...state.errors, event].slice(-100)
        : state.errors;
      return { events, errors };
    }),

  appendEvents: (newEvents) =>
    set((state) => {
      const events = [...state.events, ...newEvents].slice(-500);
      const newErrors = newEvents.filter((e) => e.kind === "session-error");
      return {
        events,
        errors: newErrors.length > 0
          ? [...state.errors, ...newErrors].slice(-100)
          : state.errors,
      };
    }),

  setStreaming: (isStreaming) => set({ isStreaming }),
  toggleCollapse: (seq) =>
    set((state) => {
      const next = new Set(state.collapsedEventIds);
      if (next.has(seq)) next.delete(seq);
      else next.add(seq);
      return { collapsedEventIds: next };
    }),
  clearAll: () =>
    set({
      events: [],
      isStreaming: false,
      collapsedEventIds: new Set(),
      errors: [],
    }),
}));
