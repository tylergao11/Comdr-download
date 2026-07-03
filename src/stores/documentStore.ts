import { create } from "zustand";

// ============================================================
// documentStore — 文档上下文状态（与 Engine _docId 生命周期对齐）
// ============================================================

export interface SerializedCompiledNode {
  fileId: string;
  name: string;
  path: string;
  components: Array<{ type: string; keyProps: Record<string, unknown>; totalProps: number }>;
  children: SerializedCompiledNode[];
  contentSize?: { width: number; height: number };
  lpos?: { x: number; y: number; z: number };
  layer?: number;
  active?: boolean;
}

export interface DiffEntryStructured {
  type: 'added' | 'removed' | 'modified';
  nodeName: string;
  nodeId: string;
  componentType?: string;
  property?: string;
  beforeValue?: unknown;
  afterValue?: unknown;
  summary: string;
}

export interface DiffBatch {
  batchId: number;
  round: number;
  entries: DiffEntryStructured[];
  timestamp: string;
}

interface DocumentState {
  // 当前文档标识
  docId: string;
  docKind: string;
  docPath: string;

  // 文档树
  treeRoot: SerializedCompiledNode | null;
  treeNodeCount: number;

  // 变更时间线（按追加顺序）
  diffBatches: DiffBatch[];
  _diffSeq: number;

  // 检索上下文（累计）
  retrieveContext: string;

  // 文档切换动画标记
  isDocSwitchAnimating: boolean;
  activeImpactNodeId: string;
  recentImpactNodeIds: string[];
  impactPulse: number;

  // Actions
  setDocTree: (data: {
    docId: string;
    docKind: string;
    docPath: string;
    tree: SerializedCompiledNode | null;
    nodeCount: number;
    isSwitch: boolean;
  }) => void;

  appendDiffBatch: (data: {
    docId: string;
    round: number;
    entries: DiffEntryStructured[];
  }) => void;

  appendRetrieve: (text: string) => void;
  setActiveImpactNode: (nodeId: string) => void;

  clearAll: () => void;
}

export const useDocumentStore = create<DocumentState>((set, get) => {
  /** 文档切换动画: 设 true，300ms 后自动复 false */
  let switchTimer: ReturnType<typeof setTimeout> | null = null;
  const triggerSwitchAnim = (setFn: (s: DocumentState) => Partial<DocumentState>) => {
    if (switchTimer) clearTimeout(switchTimer);
    set((s) => ({ ...setFn(s), isDocSwitchAnimating: true }));
    switchTimer = setTimeout(() => set({ isDocSwitchAnimating: false }), 400);
  };

  return {
    docId: '',
    docKind: '',
    docPath: '',
    treeRoot: null,
    treeNodeCount: 0,
    diffBatches: [],
    _diffSeq: 0,
    retrieveContext: '',
    isDocSwitchAnimating: false,
    activeImpactNodeId: '',
    recentImpactNodeIds: [],
    impactPulse: 0,

    setDocTree: (data) => {
      if (data.isSwitch) {
        // 文档切换: 清空 diff + 检索，重建树
        triggerSwitchAnim(() => ({
          docId: data.docId,
          docKind: data.docKind,
          docPath: data.docPath,
          treeRoot: data.tree,
          treeNodeCount: data.nodeCount,
          diffBatches: [],
          _diffSeq: 0,
          retrieveContext: '',
          activeImpactNodeId: '',
          recentImpactNodeIds: [],
          impactPulse: 0,
        }));
      } else {
        // 同文档刷新: 仅更新树，保留 diff + 检索
        set({
          docId: data.docId,
          docKind: data.docKind,
          docPath: data.docPath,
          treeRoot: data.tree,
          treeNodeCount: data.nodeCount,
        });
      }
    },

    appendDiffBatch: (data) => {
      const state = get();
      // 防御: docId 为空或跨文档的 diff 不混入
      if (!state.docId) return;
      if (data.docId && data.docId !== state.docId) return;
      const nextSeq = state._diffSeq + 1;
      const impactIds = Array.from(new Set(data.entries.map((entry) => entry.nodeId).filter(Boolean)));
      set({
        diffBatches: [
          ...state.diffBatches,
          {
            batchId: nextSeq,
            round: data.round,
            entries: data.entries,
            timestamp: new Date().toISOString(),
          },
        ],
        _diffSeq: nextSeq,
        activeImpactNodeId: impactIds[0] || state.activeImpactNodeId,
        recentImpactNodeIds: impactIds.slice(0, 12),
        impactPulse: state.impactPulse + 1,
      });
    },

    appendRetrieve: (text) => {
      const state = get();
      set({
        retrieveContext: state.retrieveContext
          ? state.retrieveContext + '\n\n' + text
          : text,
      });
    },

    setActiveImpactNode: (nodeId) => {
      const state = get();
      set({
        activeImpactNodeId: nodeId,
        recentImpactNodeIds: nodeId
          ? Array.from(new Set([nodeId, ...state.recentImpactNodeIds])).slice(0, 12)
          : state.recentImpactNodeIds,
        impactPulse: state.impactPulse + 1,
      });
    },

    clearAll: () => {
      if (switchTimer) clearTimeout(switchTimer);
      set({
        docId: '', docKind: '', docPath: '',
        treeRoot: null, treeNodeCount: 0,
        diffBatches: [], _diffSeq: 0,
        retrieveContext: '',
        isDocSwitchAnimating: false,
        activeImpactNodeId: '',
        recentImpactNodeIds: [],
        impactPulse: 0,
      });
    },
  };
});
