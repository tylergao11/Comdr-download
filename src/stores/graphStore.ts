import { create } from "zustand";
import { HIDDEN_NODE_KINDS, displayModeFromZoom, type DisplayMode } from "../lib/color";
import type { ViewFocusPacket } from "./eventStore";
import {
  DEFAULT_RENDER_NODE_BUDGET,
  buildFullGraphIndex,
  expandNodeProjection,
  projectInitialGraph,
  type FullGraphIndex,
} from "../services/graph-projection";

export type { ViewFocusPacket } from "./eventStore";

export interface GraphNode {
  id: string;
  label: string;
  kind: string;
  /** File path or originId from hypergraph snapshot. */
  path: string;
  /** Document namespace from hypergraph snapshot — preserved for downstream consumers. */
  namespace?: string;
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: string;
  label?: string;
  props?: Record<string, unknown>;
}

/** 所有边类型（供 UI 过滤面板枚举） */
export const ALL_EDGE_KINDS = ['belongsTo', 'hasComp', 'typeOf', 'calls', 'triggers', 'refs', 'imports'] as const;

export const PERSPECTIVES = ['structure', 'component', 'asset', 'code', 'impact'] as const;
export type Perspective = typeof PERSPECTIVES[number];

export const PERSPECTIVE_LABELS: Record<Perspective, string> = {
  structure: '结构',
  component: '组件',
  asset: '资产',
  code: '代码',
  impact: '影响',
};

/** 每个视角可见的边类型 */
export const PERSPECTIVE_EDGES: Record<Perspective, Set<string>> = {
  structure: new Set(['belongsTo', 'hasComp']),
  component: new Set(['hasComp', 'typeOf', 'refs']),
  asset: new Set(['refs']),
  code: new Set(['imports', 'calls', 'triggers', 'invokesHandler', 'readsComponentData', 'opensUi', 'loadsResource', 'instantiatesAsset', 'readsState', 'writesState', 'dispatchesEvent', 'listensEvent', 'sendsCommand', 'bindsCommand']),
  impact: new Set(), // empty = show all
};

/** 每个视角相关的节点类型 */
export const PERSPECTIVE_NODES: Record<Perspective, Set<string>> = {
  structure: new Set(['document', 'node', 'component']),
  component: new Set(['component', 'node', 'script', 'resourcePath']),
  asset: new Set(['asset', 'resourcePath', 'document', 'node', 'component']),
  code: new Set(['script', 'method', 'component', 'event', 'stateField', 'protocolCommand', 'protocolBinding']),
  impact: new Set(), // empty = show all
};

/** 边类型中文标签 */
export const EDGE_KIND_LABELS: Record<string, string> = {
  belongsTo: '父子归属', hasComp: '组件挂载',
  typeOf: '脚本绑定', calls: '方法调用', triggers: '事件触发',
  refs: '属性引用', imports: '脚本导入',
};

// ── BFS neighbor highlight ──

/** Build adjacency map from edges: nodeId → Set<neighborId>. */
function buildAdjacency(edges: GraphEdge[]): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  const add = (a: string, b: string) => {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a)!.add(b);
  };
  for (const e of edges) {
    add(e.source, e.target);
    add(e.target, e.source);
  }
  return adj;
}

function appendAdjacency(current: Map<string, Set<string>>, edges: GraphEdge[]): Map<string, Set<string>> {
  const next = new Map<string, Set<string>>();
  for (const [id, neighbors] of current) {
    next.set(id, new Set(neighbors));
  }
  const add = (a: string, b: string) => {
    const existing = next.get(a);
    if (existing) existing.add(b);
    else next.set(a, new Set([b]));
  };
  for (const edge of edges) {
    add(edge.source, edge.target);
    add(edge.target, edge.source);
  }
  return next;
}

function buildNodeKindMap(nodes: GraphNode[]): Map<string, string> {
  return new Map(nodes.map((node) => [node.id, node.kind]));
}

/**
 * BFS from rootId to `depth` hops.
 * Returns all reachable node IDs (excluding rootId),
 * filtering out HIDDEN_NODE_KINDS.
 */
function bfsNeighbors(
  rootId: string,
  depth: number,
  adj: Map<string, Set<string>>,
  nodeKindMap: Map<string, string>,
): string[] {
  if (depth < 1) return [];
  const visited = new Set<string>([rootId]);
  const result: string[] = [];
  let frontier = [rootId];

  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const nid of frontier) {
      const neighbors = adj.get(nid);
      if (!neighbors) continue;
      for (const nb of neighbors) {
        if (visited.has(nb)) continue;
        visited.add(nb);
        const kind = nodeKindMap.get(nb);
        if (kind && !HIDDEN_NODE_KINDS.has(kind)) {
          result.push(nb);
        }
        next.push(nb);
      }
    }
    frontier = next;
    if (frontier.length === 0) break;
  }
  return result;
}

/** Compute highlighted node IDs for the given root node. */
function computeHighlighted(
  rootId: string,
  depth: number,
  adj: Map<string, Set<string>>,
  nodeKindMap: Map<string, string>,
): string[] {
  return bfsNeighbors(rootId, depth, adj, nodeKindMap);
}

/** Shallow array equality — avoids unnecessary state writes. */
function arrEq(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

interface GraphState {
  // ── 完整数据索引（不直接进入 Pixi）──
  fullNodes: GraphNode[];
  fullEdges: GraphEdge[];
  fullGraphIndex: FullGraphIndex | null;
  renderBudget: number;
  hiddenNodeCount: number;
  hiddenEdgeCount: number;
  // ── 原始数据 ──
  nodes: GraphNode[];
  edges: GraphEdge[];
  nodeIdSet: Set<string>;
  edgeIdSet: Set<string>;
  nodeKindMap: Map<string, string>;
  adjacency: Map<string, Set<string>>;
  /** Monotonic snapshot/content revision. Renderer refreshes from this, not counts. */
  graphRevision: number;
  /** Workspace path that produced the currently loaded graph. */
  snapshotProjectPath: string;
  /** 快照真实总数——收到即刻写入，不等渲染 */
  totalNodeCount: number;
  totalEdgeCount: number;
  /** 已加载进模拟的节点数（分帧进度） */
  loadedCount: number;
  /** 分帧加载进行中——GraphCanvas 在此期间不触发 rebuildSim */
  isLoading: boolean;
  /** 力导向模拟是否已收敛稳定 */
  simStable: boolean;

  // ── 选择 / 高亮 ──
  selectedNodeId: string | null;
  /** 选中节点的 N 度邻居 ID 列表（selectNode 时按 expansionDepth BFS 计算，仅控制高亮范围） */
  highlightedNodeIds: string[];
  /** Commander retrieve 结果中引用的节点 ID */
  referencedNodeIds: string[];
  /** GraphAnswerPacket.view — 查询答案的唯一 View 聚焦真相源。 */
  viewFocus: ViewFocusPacket | null;
  answerFocusNodeIds: string[];
  answerFocusEdgeIds: string[];
  answerDimNodeIds: string[];
  answerCollapsedBuckets: ViewFocusPacket["collapsedBuckets"];
  answerFocusLanes: ViewFocusPacket["lanes"];

  // ── 搜索 ──
  searchResults: GraphNode[];
  searchQuery: string;

  // ── 展示控制 ──
  displayMode: DisplayMode;
  edgeTypeFilter: Set<string>;
  expansionDepth: number;

  // ── 视角 ──
  perspective: Perspective;

  // ── 脉冲高亮 ──
  pulseNodeIds: string[];

  // ── Actions ──
  setNodes: (nodes: GraphNode[]) => void;
  setEdges: (edges: GraphEdge[]) => void;
  appendNodes: (nodes: GraphNode[]) => void;
  appendEdges: (edges: GraphEdge[]) => void;
  setFullGraph: (nodes: GraphNode[], edges: GraphEdge[]) => void;
  applyInitialProjection: () => { nodes: GraphNode[]; edges: GraphEdge[] };
  materializeNode: (id: string) => boolean;
  setTotals: (nodeCount: number, edgeCount: number) => void;
  setSnapshotProjectPath: (projectPath: string) => void;
  setLoading: (v: boolean) => void;
  setSimStable: (v: boolean) => void;
  selectNode: (id: string | null) => void;
  recomputeSelection: () => void;
  setReferencedNodeIds: (ids: string[]) => void;
  setViewFocus: (packet: ViewFocusPacket | null) => void;
  setSearchQuery: (q: string) => void;
  setSearchResults: (results: GraphNode[]) => void;
  setDisplayMode: (mode: DisplayMode) => void;
  /** Set zoom level — derives and stores the corresponding DisplayMode. */
  setZoom: (zoom: number) => void;
  setEdgeTypeFilter: (filter: Set<string>) => void;
  setExpansionDepth: (depth: number) => void;
  setPerspective: (p: Perspective) => void;
  setPulseNodeIds: (ids: string[]) => void;
  reset: () => void;
}

export const useGraphStore = create<GraphState>((set, get) => ({
  fullNodes: [],
  fullEdges: [],
  fullGraphIndex: null,
  renderBudget: DEFAULT_RENDER_NODE_BUDGET,
  hiddenNodeCount: 0,
  hiddenEdgeCount: 0,
  nodes: [],
  edges: [],
  nodeIdSet: new Set<string>(),
  edgeIdSet: new Set<string>(),
  nodeKindMap: new Map<string, string>(),
  adjacency: new Map<string, Set<string>>(),
  graphRevision: 0,
  snapshotProjectPath: '',
  totalNodeCount: 0,
  totalEdgeCount: 0,
  loadedCount: 0,
  isLoading: false,
  simStable: false,
  selectedNodeId: null,
  highlightedNodeIds: [],
  referencedNodeIds: [],
  viewFocus: null,
  answerFocusNodeIds: [],
  answerFocusEdgeIds: [],
  answerDimNodeIds: [],
  answerCollapsedBuckets: [],
  answerFocusLanes: [],
  searchResults: [],
  searchQuery: '',

  displayMode: 'explore',
  edgeTypeFilter: new Set<string>(),
  expansionDepth: 1,

  perspective: 'structure' as Perspective,

  pulseNodeIds: [],

  setNodes: (nodes) => set((state) => ({
    nodes,
    loadedCount: nodes.length,
    nodeIdSet: new Set(nodes.map((node) => node.id)),
    nodeKindMap: buildNodeKindMap(nodes),
    graphRevision: state.graphRevision + 1,
  })),
  setEdges: (edges) => set((state) => ({
    edges,
    edgeIdSet: new Set(edges.map((edge) => edge.id)),
    adjacency: buildAdjacency(edges),
    graphRevision: state.graphRevision + 1,
  })),

  appendNodes: (newNodes) =>
    set((state) => {
      const unique = newNodes.filter((n) => !state.nodeIdSet.has(n.id));
      if (unique.length === 0) return state;
      const nodes = [...state.nodes, ...unique];
      const nodeIdSet = new Set(state.nodeIdSet);
      const nodeKindMap = new Map(state.nodeKindMap);
      for (const node of unique) {
        nodeIdSet.add(node.id);
        nodeKindMap.set(node.id, node.kind);
      }
      return { nodes, loadedCount: nodes.length, nodeIdSet, nodeKindMap, graphRevision: state.graphRevision + 1 };
    }),

  appendEdges: (newEdges) =>
    set((state) => {
      const unique = newEdges.filter((e) => !state.edgeIdSet.has(e.id));
      if (unique.length === 0) return state;
      const edgeIdSet = new Set(state.edgeIdSet);
      for (const edge of unique) edgeIdSet.add(edge.id);
      return {
        edges: [...state.edges, ...unique],
        edgeIdSet,
        adjacency: appendAdjacency(state.adjacency, unique),
        graphRevision: state.graphRevision + 1,
      };
    }),

  setFullGraph: (nodes, edges) => {
    const index = buildFullGraphIndex(nodes, edges);
    set({
      fullNodes: nodes,
      fullEdges: edges,
      fullGraphIndex: index,
      hiddenNodeCount: 0,
      hiddenEdgeCount: 0,
    });
  },

  applyInitialProjection: () => {
    const state = get();
    if (!state.fullGraphIndex) return { nodes: [], edges: [] };
    const projection = projectInitialGraph(state.fullGraphIndex, state.renderBudget);
    set({
      nodes: projection.nodes,
      edges: projection.edges,
      nodeIdSet: new Set(projection.nodes.map((node) => node.id)),
      edgeIdSet: new Set(projection.edges.map((edge) => edge.id)),
      nodeKindMap: buildNodeKindMap(projection.nodes),
      adjacency: buildAdjacency(projection.edges),
      loadedCount: projection.nodes.length,
      hiddenNodeCount: projection.hiddenNodeCount,
      hiddenEdgeCount: projection.hiddenEdgeCount,
      graphRevision: state.graphRevision + 1,
    });
    return { nodes: projection.nodes, edges: projection.edges };
  },

  materializeNode: (id) => {
    const state = get();
    if (!state.fullGraphIndex || !state.fullGraphIndex.nodeById.has(id)) return false;
    if (state.nodeIdSet.has(id)) return true;
    const projection = expandNodeProjection(state.fullGraphIndex, id, state.nodeIdSet);
    if (!projection) return false;

    let removedExisting = false;
    for (const nodeId of state.nodeIdSet) {
      if (!projection.visibleNodeIds.has(nodeId)) {
        removedExisting = true;
        break;
      }
    }

    if (!removedExisting) {
      const newNodes = projection.nodes.filter((node) => !state.nodeIdSet.has(node.id));
      const newEdges = projection.edges.filter((edge) => !state.edgeIdSet.has(edge.id));
      if (newNodes.length === 0 && newEdges.length === 0) {
        set({
          hiddenNodeCount: projection.hiddenNodeCount,
          hiddenEdgeCount: projection.hiddenEdgeCount,
        });
        return true;
      }

      const nodes = [...state.nodes, ...newNodes];
      const edges = [...state.edges, ...newEdges];
      const nodeIdSet = new Set(state.nodeIdSet);
      const edgeIdSet = new Set(state.edgeIdSet);
      const nodeKindMap = new Map(state.nodeKindMap);
      for (const node of newNodes) {
        nodeIdSet.add(node.id);
        nodeKindMap.set(node.id, node.kind);
      }
      for (const edge of newEdges) edgeIdSet.add(edge.id);

      set({
        nodes,
        edges,
        nodeIdSet,
        edgeIdSet,
        nodeKindMap,
        adjacency: appendAdjacency(state.adjacency, newEdges),
        loadedCount: nodes.length,
        hiddenNodeCount: projection.hiddenNodeCount,
        hiddenEdgeCount: projection.hiddenEdgeCount,
        graphRevision: state.graphRevision + 1,
        isLoading: false,
        simStable: false,
      });
      return true;
    }

    set({
      nodes: projection.nodes,
      edges: projection.edges,
      nodeIdSet: new Set(projection.nodes.map((node) => node.id)),
      edgeIdSet: new Set(projection.edges.map((edge) => edge.id)),
      nodeKindMap: buildNodeKindMap(projection.nodes),
      adjacency: buildAdjacency(projection.edges),
      loadedCount: projection.nodes.length,
      hiddenNodeCount: projection.hiddenNodeCount,
      hiddenEdgeCount: projection.hiddenEdgeCount,
      graphRevision: state.graphRevision + 1,
      isLoading: false,
      simStable: false,
    });
    return true;
  },

  setTotals: (nodeCount, edgeCount) =>
    set({ totalNodeCount: nodeCount, totalEdgeCount: edgeCount }),

  setSnapshotProjectPath: (projectPath) =>
    set({ snapshotProjectPath: projectPath }),

  setLoading: (v) => set({ isLoading: v }),

  setSimStable: (v) => set({ simStable: v }),

  selectNode: (id) =>
    set((state) => {
      const highlighted = id
        ? computeHighlighted(id, state.expansionDepth, state.adjacency, state.nodeKindMap)
        : [];
      return {
        selectedNodeId: id,
        highlightedNodeIds: highlighted,
      };
    }),

  /**
   * Re-run neighbor highlight for the currently selected node.
   * Call after edges change (e.g. progressive batch loading completes)
   * so the highlight set stays current.
   */
  recomputeSelection: () =>
    set((state) => {
      if (!state.selectedNodeId) return state;
      const highlighted = computeHighlighted(
        state.selectedNodeId, state.expansionDepth, state.adjacency, state.nodeKindMap,
      );
      if (arrEq(highlighted, state.highlightedNodeIds)) return state;
      return { highlightedNodeIds: highlighted };
    }),

  setReferencedNodeIds: (ids) =>
    set({ referencedNodeIds: ids }),

  setViewFocus: (packet) =>
    set({
      viewFocus: packet,
      answerFocusNodeIds: packet?.focusNodeIds || [],
      answerFocusEdgeIds: packet?.focusEdgeIds || [],
      answerDimNodeIds: packet?.dimNodeIds || [],
      answerCollapsedBuckets: packet?.collapsedBuckets || [],
      answerFocusLanes: packet?.lanes || [],
    }),

  setSearchQuery: (q) => set({ searchQuery: q }),
  setSearchResults: (results) => set({ searchResults: results }),

  setDisplayMode: (mode) => set({ displayMode: mode }),

  setZoom: (zoom) => set({ displayMode: displayModeFromZoom(zoom) }),

  setEdgeTypeFilter: (filter) => set({ edgeTypeFilter: filter }),

  setExpansionDepth: (depth) =>
    set((state) => {
      const expansionDepth = Math.max(1, Math.min(5, depth));
      if (!state.selectedNodeId) return { expansionDepth };
      const highlightedNodeIds = computeHighlighted(
        state.selectedNodeId,
        expansionDepth,
        state.adjacency,
        state.nodeKindMap,
      );
      return { expansionDepth, highlightedNodeIds };
    }),

  setPerspective: (p: Perspective) => set({ perspective: p }),
  setPulseNodeIds: (ids: string[]) => set({ pulseNodeIds: ids }),

  reset: () =>
    set({
      nodes: [],
      edges: [],
      fullNodes: [],
      fullEdges: [],
      fullGraphIndex: null,
      renderBudget: DEFAULT_RENDER_NODE_BUDGET,
      hiddenNodeCount: 0,
      hiddenEdgeCount: 0,
      nodeIdSet: new Set<string>(),
      edgeIdSet: new Set<string>(),
      nodeKindMap: new Map<string, string>(),
      adjacency: new Map<string, Set<string>>(),
      graphRevision: 0,
      snapshotProjectPath: '',
      totalNodeCount: 0,
      totalEdgeCount: 0,
      loadedCount: 0,
      isLoading: false,
      simStable: false,
      selectedNodeId: null,
      highlightedNodeIds: [],
      referencedNodeIds: [],
      viewFocus: null,
      answerFocusNodeIds: [],
      answerFocusEdgeIds: [],
      answerDimNodeIds: [],
      answerCollapsedBuckets: [],
      answerFocusLanes: [],
      searchResults: [],
      searchQuery: '',
      displayMode: 'explore',
      edgeTypeFilter: new Set<string>(),
      expansionDepth: 1,
      perspective: 'structure' as Perspective,
      pulseNodeIds: [],
    }),
}));

/**
 * Derived selector: highlightedNodeIds ∪ referencedNodeIds.
 * Not stored in state — computed on read. No manual sync needed.
 */
export function autoHighlightIds(state: GraphState): string[] {
  if (!state.highlightedNodeIds.length && !state.referencedNodeIds.length) return [];
  if (!state.highlightedNodeIds.length) return state.referencedNodeIds;
  if (!state.referencedNodeIds.length) return state.highlightedNodeIds;
  return [...new Set([...state.highlightedNodeIds, ...state.referencedNodeIds])];
}
