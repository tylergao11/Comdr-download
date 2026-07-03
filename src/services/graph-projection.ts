import type { GraphEdge, GraphNode } from "../stores/graphStore";

export const DEFAULT_RENDER_NODE_BUDGET = 5000;

const SEMANTIC_EDGE_KINDS = new Set([
  "calls",
  "triggers",
  "refs",
  "imports",
  "defines",
  "usesSymbol",
  "bindsCommand",
  "bindingUsesCodec",
  "bindingEmitsEvent",
  "dispatchesEvent",
  "listensEvent",
  "sendsCommand",
  "readsState",
  "writesState",
  "invokesHandler",
  "readsComponentData",
  "opensUi",
  "loadsResource",
  "instantiatesAsset",
]);

const KIND_KEEP_WEIGHT: Record<string, number> = {
  document: 100,
  script: 90,
  component: 82,
  protocolCommand: 80,
  protocolBinding: 80,
  event: 76,
  stateField: 74,
  method: 42,
  node: 36,
  asset: 30,
  resourcePath: 28,
};

export interface FullGraphIndex {
  nodes: GraphNode[];
  edges: GraphEdge[];
  nodeById: Map<string, GraphNode>;
  edgesById: Map<string, GraphEdge>;
  incidentEdgesByNode: Map<string, GraphEdge[]>;
  semanticEdgesByNode: Map<string, GraphEdge[]>;
  parentByChild: Map<string, string>;
  childrenByParent: Map<string, string[]>;
  degreeByNode: Map<string, number>;
  semanticDegreeByNode: Map<string, number>;
  depthByNode: Map<string, number>;
}

export interface ProjectionResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
  visibleNodeIds: Set<string>;
  hiddenNodeCount: number;
  hiddenEdgeCount: number;
}

export function buildFullGraphIndex(nodes: GraphNode[], edges: GraphEdge[]): FullGraphIndex {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const edgesById = new Map<string, GraphEdge>();
  const incidentEdgesByNode = new Map<string, GraphEdge[]>();
  const semanticEdgesByNode = new Map<string, GraphEdge[]>();
  const parentByChild = new Map<string, string>();
  const childrenByParent = new Map<string, string[]>();
  const degreeByNode = new Map(nodes.map((node) => [node.id, 0]));
  const semanticDegreeByNode = new Map(nodes.map((node) => [node.id, 0]));

  const addEdge = (map: Map<string, GraphEdge[]>, nodeId: string, edge: GraphEdge) => {
    const list = map.get(nodeId);
    if (list) list.push(edge);
    else map.set(nodeId, [edge]);
  };

  for (const edge of edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;
    edgesById.set(edge.id, edge);
    addEdge(incidentEdgesByNode, edge.source, edge);
    if (edge.target !== edge.source) addEdge(incidentEdgesByNode, edge.target, edge);
    degreeByNode.set(edge.source, (degreeByNode.get(edge.source) || 0) + 1);
    degreeByNode.set(edge.target, (degreeByNode.get(edge.target) || 0) + 1);

    if (edge.kind === "belongsTo") {
      parentByChild.set(edge.source, edge.target);
      const children = childrenByParent.get(edge.target);
      if (children) children.push(edge.source);
      else childrenByParent.set(edge.target, [edge.source]);
    } else if (SEMANTIC_EDGE_KINDS.has(edge.kind)) {
      addEdge(semanticEdgesByNode, edge.source, edge);
      if (edge.target !== edge.source) addEdge(semanticEdgesByNode, edge.target, edge);
      semanticDegreeByNode.set(edge.source, (semanticDegreeByNode.get(edge.source) || 0) + 1);
      semanticDegreeByNode.set(edge.target, (semanticDegreeByNode.get(edge.target) || 0) + 1);
    }
  }

  return {
    nodes,
    edges: [...edgesById.values()],
    nodeById,
    edgesById,
    incidentEdgesByNode,
    semanticEdgesByNode,
    parentByChild,
    childrenByParent,
    degreeByNode,
    semanticDegreeByNode,
    depthByNode: computeDepths(nodes, parentByChild, childrenByParent),
  };
}

export function projectInitialGraph(index: FullGraphIndex, budget = DEFAULT_RENDER_NODE_BUDGET): ProjectionResult {
  return projectGraph(index, { budget });
}

export function expandNodeProjection(
  index: FullGraphIndex,
  targetId: string,
  currentVisibleNodeIds: Set<string>,
): ProjectionResult | null {
  if (!index.nodeById.has(targetId)) return null;
  const visible = new Set(currentVisibleNodeIds);
  const protectedIds = collectFocusSet(index, targetId);
  for (const id of protectedIds) visible.add(id);
  return buildProjectionResult(index, visible);
}

function projectGraph(
  index: FullGraphIndex,
  options: { budget: number; protectedIds?: Set<string> },
): ProjectionResult {
  const visible = new Set(index.nodes.map((node) => node.id));
  const budget = Math.max(1, options.budget);
  const protectedIds = new Set(options.protectedIds || []);

  if (visible.size > budget) {
    peelOrphans(index, visible, protectedIds);
  }

  while (visible.size > budget) {
    if (!pruneOneLayer(index, visible, protectedIds, budget)) break;
  }

  return buildProjectionResult(index, visible);
}

function pruneOneLayer(
  index: FullGraphIndex,
  visible: Set<string>,
  protectedIds: Set<string>,
  budget: number,
): boolean {
  const childCounts = countVisibleChildren(index, visible);
  let candidates = index.nodes.filter((node) => (
    visible.has(node.id)
    && !protectedIds.has(node.id)
    && (childCounts.get(node.id) || 0) === 0
  ));

  if (candidates.length === 0) {
    candidates = index.nodes.filter((node) => visible.has(node.id) && !protectedIds.has(node.id));
  }
  if (candidates.length === 0) return false;

  candidates.sort((a, b) => pruneScore(a, index) - pruneScore(b, index));
  const removeCount = Math.min(visible.size - budget, candidates.length);
  for (let i = 0; i < removeCount; i++) visible.delete(candidates[i].id);
  return true;
}

function peelOrphans(index: FullGraphIndex, visible: Set<string>, protectedIds: Set<string>): void {
  for (const node of index.nodes) {
    if (protectedIds.has(node.id)) continue;
    if ((index.degreeByNode.get(node.id) || 0) === 0) visible.delete(node.id);
  }
}

function countVisibleChildren(index: FullGraphIndex, visible: Set<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [parentId, childIds] of index.childrenByParent) {
    if (!visible.has(parentId)) continue;
    let count = 0;
    for (const childId of childIds) {
      if (visible.has(childId)) count++;
    }
    if (count > 0) counts.set(parentId, count);
  }
  return counts;
}

function pruneScore(node: GraphNode, index: FullGraphIndex): number {
  const kindWeight = KIND_KEEP_WEIGHT[node.kind] ?? 20;
  const semanticDegree = index.semanticDegreeByNode.get(node.id) || 0;
  const degree = index.degreeByNode.get(node.id) || 0;
  const depth = index.depthByNode.get(node.id) || 0;
  return kindWeight * 100_000 + semanticDegree * 10_000 + degree * 100 - depth;
}

function buildProjectionResult(index: FullGraphIndex, visibleNodeIds: Set<string>): ProjectionResult {
  const nodes = index.nodes.filter((node) => visibleNodeIds.has(node.id));
  const edges = index.edges.filter((edge) => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target));
  return {
    nodes,
    edges,
    visibleNodeIds,
    hiddenNodeCount: Math.max(0, index.nodes.length - nodes.length),
    hiddenEdgeCount: Math.max(0, index.edges.length - edges.length),
  };
}

function computeDepths(
  nodes: GraphNode[],
  parentByChild: Map<string, string>,
  childrenByParent: Map<string, string[]>,
): Map<string, number> {
  const nodeIds = new Set(nodes.map((node) => node.id));
  const roots = nodes.filter((node) => !parentByChild.has(node.id)).map((node) => node.id);
  const depthByNode = new Map<string, number>();
  const queue: Array<{ id: string; depth: number }> = roots.map((id) => ({ id, depth: 0 }));

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    if (depthByNode.has(item.id)) continue;
    depthByNode.set(item.id, item.depth);
    const children = childrenByParent.get(item.id) || [];
    for (const childId of children) {
      if (nodeIds.has(childId)) queue.push({ id: childId, depth: item.depth + 1 });
    }
  }

  for (const node of nodes) {
    if (!depthByNode.has(node.id)) depthByNode.set(node.id, 0);
  }
  return depthByNode;
}

function collectFocusSet(index: FullGraphIndex, targetId: string): Set<string> {
  const protectedIds = new Set<string>([targetId]);
  let cursor = targetId;
  for (let depth = 0; depth < 16; depth++) {
    const parent = index.parentByChild.get(cursor);
    if (!parent) break;
    protectedIds.add(parent);
    cursor = parent;
  }

  const addLimited = (ids: string[], limit: number) => {
    for (const id of ids.slice(0, limit)) {
      if (index.nodeById.has(id)) protectedIds.add(id);
    }
  };

  const semanticNeighbors = (index.semanticEdgesByNode.get(targetId) || [])
    .map((edge) => edge.source === targetId ? edge.target : edge.source);
  addLimited(uniqueByScore(semanticNeighbors, index), 80);

  const incidentNeighbors = (index.incidentEdgesByNode.get(targetId) || [])
    .map((edge) => edge.source === targetId ? edge.target : edge.source);
  addLimited(uniqueByScore(incidentNeighbors, index), 60);

  const children = index.childrenByParent.get(targetId) || [];
  addLimited(uniqueByScore(children, index), 80);

  return protectedIds;
}

function uniqueByScore(ids: string[], index: FullGraphIndex): string[] {
  return [...new Set(ids)]
    .filter((id) => index.nodeById.has(id))
    .sort((a, b) => {
      const an = index.nodeById.get(a)!;
      const bn = index.nodeById.get(b)!;
      return pruneScore(bn, index) - pruneScore(an, index);
    });
}
