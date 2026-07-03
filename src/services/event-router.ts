/**
 * Event Router — pure function that maps ExecutionEvent → StoreUpdates.
 * No side effects, no store imports. The caller (useFileWatcher) applies
 * the returned updates to the relevant Zustand stores.
 */

import type { ExecutionEvent, HypergraphEventData, DocTreeEventData, DocDiffEventData, ViewFocusPacket } from "../stores/eventStore";
import { normalizeHypergraphSnapshot } from "./hypergraph-normalize";

export interface TokenStoreUpdate {
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
  round: number;
}

export interface SessionStoreUpdate {
  sessionStatus?: "idle" | "running" | "error" | "completed";
  activeRound?: number;
  currentInput?: string;
  operationDesc?: string;
  /** Tracks whether the most recent command produced an error (drives agentStatus selector). */
  hasRecentError?: boolean;
  /** Signals useFileWatcher to call startSession() before applying other fields. */
  _sessionStarted?: boolean;
}

export interface GraphStoreUpdate {
  referencedNodeIds?: string[];
  pulseNodeIds?: string[];
  viewFocus?: ViewFocusPacket | null;
  hypergraph?: HypergraphEventData;
}

export type DocumentStoreUpdate =
  | { action: 'setDocTree'; data: DocTreeEventData }
  | { action: 'appendDiffBatch'; data: DocDiffEventData }
  | { action: 'appendRetrieve'; text: string };

export interface StoreUpdates {
  session: SessionStoreUpdate | null;
  token: TokenStoreUpdate | null;
  graph: GraphStoreUpdate | null;
  document?: DocumentStoreUpdate;
}

const EMPTY: StoreUpdates = { session: null, token: null, graph: null };

const KNOWN_KINDS = new Set([
  'session-start', 'session-done', 'session-error',
  'round-start', 'command-executed', 'hypergraph-sync', 'token-update',
  'doc-tree', 'doc-diff', 'doc-retrieve',
]);

const safeNum = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && !Number.isNaN(v) ? v : fallback;

const COMMAND_OPERATION_LABELS: Record<string, string> = {
  retrieve: "扫描上下文",
  open: "展开文档",
  compile: "编译蓝图",
  write: "写入资产",
  save: "保存场景",
  "add-node": "装配节点",
  "add-comp": "安装组件",
  set: "设置属性",
  rename: "重命名节点",
  "delete-node": "删除节点",
  reparent: "改接层级",
  done: "完成回声",
};

function describeCommandOperation(type: string, ok: boolean | undefined): string {
  if (ok === false) return "变更受阻";

  const normalized = type.toLowerCase();
  const label = COMMAND_OPERATION_LABELS[normalized];
  if (label) return label;

  if (normalized.includes("retrieve") || normalized.includes("query") || normalized.includes("search")) return "扫描场景";
  if (normalized.includes("node") || normalized.includes("create") || normalized.includes("spawn")) return "装配节点";
  if (normalized.includes("comp") || normalized.includes("component") || normalized.includes("attach")) return "安装组件";
  if (normalized.includes("set") || normalized.includes("prop") || normalized.includes("move") || normalized.includes("resize")) return "设置属性";
  if (normalized.includes("write") || normalized.includes("patch") || normalized.includes("edit")) return "写入资源";
  if (normalized.includes("save") || normalized.includes("commit") || normalized.includes("sync")) return "保存场景";
  return "更新场景";
}

/**
 * Pure function: maps a single ExecutionEvent to the store updates it implies.
 * Single source of truth for event→store routing.
 */
export function routeEvent(event: ExecutionEvent): StoreUpdates {
  if (!KNOWN_KINDS.has(event.kind)) {
    console.warn('[view] Unknown event kind:', event.kind);
    return EMPTY;
  }

  switch (event.kind) {
    case "session-start":
      return {
        session: {
          _sessionStarted: true,
          sessionStatus: "running",
          activeRound: event.round,
          currentInput: event.message ? String(event.message) : "",
          operationDesc: `星历开始观测 · R${event.round}`,
          hasRecentError: false,
        },
        token: null,
        graph: null,
      };

    case "session-done": {
      // 映射 engine status → view SessionStatus
      const statusMap: Record<string, SessionStoreUpdate["sessionStatus"]> = {
        completed: "completed",
        cancelled: "completed",
        max_rounds: "error",
        error: "error",
        blocked: "error",
      };
      const status = (event.status && statusMap[event.status]) ? statusMap[event.status] : "completed";
      const session: SessionStoreUpdate = {
        sessionStatus: status,
        operationDesc: event.status === 'blocked' ? '执行受阻' : '执行完成',
        hasRecentError: event.status === 'error' || event.status === 'max_rounds' || event.status === 'blocked',
      };
      return { session, token: null, graph: null };
    }

    case "session-error":
      return {
        session: {
          sessionStatus: "error",
          operationDesc: event.error || "执行错误",
          hasRecentError: true,
        },
        token: null,
        graph: null,
      };

    case "round-start": {
      const tokenUpdate: TokenStoreUpdate | null = event.usage
        ? {
            promptTokens: safeNum(event.usage.promptTokens),
            completionTokens: safeNum(event.usage.completionTokens),
            cacheHitTokens: safeNum(event.usage.cacheHitTokens),
            cacheMissTokens: safeNum(event.usage.cacheMissTokens),
            round: safeNum(event.round),
          }
        : null;

      const session: SessionStoreUpdate = {
        activeRound: safeNum(event.round),
        operationDesc: `执行中 · R${event.round}`,
        hasRecentError: false,
      };

      return {
        session,
        token: tokenUpdate,
        graph: null,
      };
    }

    case "command-executed": {
      const cmd = event.command?.type || "?";
      const ok = event.result?.ok;

      const session: SessionStoreUpdate = {
        operationDesc: describeCommandOperation(cmd, ok),
        hasRecentError: !ok,
      };

      // 从执行结果中提取受影响的节点 ID 用于脉冲高亮
      const pulseNodeIds: string[] = [];
      const data = event.result?.data as Record<string, unknown> | undefined;
      if (data) {
        if (typeof data.fileId === "string") pulseNodeIds.push(data.fileId);
        if (typeof data.nodeId === "string" && !pulseNodeIds.includes(data.nodeId)) pulseNodeIds.push(data.nodeId);
      }
      if (event.referencedNodeIds && Array.isArray(event.referencedNodeIds)) {
        for (const id of event.referencedNodeIds) {
          if (!pulseNodeIds.includes(id)) pulseNodeIds.push(id);
        }
      }
      const resultData = event.result?.data as Record<string, unknown> | undefined;
      const viewFocus = event.viewFocus || (resultData?.viewFocus as ViewFocusPacket | undefined) || null;

      return {
        session,
        token: null,
        graph: {
          referencedNodeIds: pulseNodeIds.length > 0 ? pulseNodeIds : undefined,
          pulseNodeIds: pulseNodeIds.length > 0 ? pulseNodeIds : undefined,
          viewFocus,
        },
      };
    }

    case "hypergraph-sync":
      return {
        session: null,
        token: null,
        graph: {
          hypergraph: event.hypergraph ? normalizeHypergraphSnapshot(event.hypergraph) : undefined,
        },
      };

    case "token-update":
      return {
        session: null,
        token: event.usage
          ? {
              promptTokens: safeNum(event.usage.promptTokens),
              completionTokens: safeNum(event.usage.completionTokens),
              cacheHitTokens: safeNum(event.usage.cacheHitTokens),
              cacheMissTokens: safeNum(event.usage.cacheMissTokens),
              round: safeNum(event.round),
            }
          : null,
        graph: null,
      };

    case "doc-tree":
      return {
        session: null,
        token: null,
        graph: null,
        document: event.docTree
          ? { action: 'setDocTree', data: event.docTree }
          : undefined,
      };

    case "doc-diff":
      return {
        session: null,
        token: null,
        graph: null,
        document: event.docDiff
          ? { action: 'appendDiffBatch', data: event.docDiff }
          : undefined,
      };

    case "doc-retrieve":
      return {
        session: null,
        token: null,
        graph: null,
        document: event.docRetrieve
          ? { action: 'appendRetrieve', text: event.docRetrieve.accumulated }
          : undefined,
      };

    default:
      return EMPTY;
  }
}
