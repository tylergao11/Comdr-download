import type { GraphEdge, Perspective, GraphNode, ViewFocusPacket } from "../stores/graphStore";
import { PERSPECTIVE_EDGES, PERSPECTIVE_NODES } from "../stores/graphStore";

export interface GraphPresentationContext {
  perspective?: Perspective;
  selectedNodeId: string | null;
  highlightedNodeIds: string[];
  referencedNodeIds: string[];
  searchResultIds: string[];
  activeDocumentPath: string;
  recentImpactNodeIds: string[];
  viewFocus?: ViewFocusPacket | null;
}

function contextPerspective(context: GraphPresentationContext): Perspective {
  return context.perspective ?? "structure";
}

export function normalizeGraphPath(value: string | undefined): string {
  return (value || "")
    .replace(/\\/g, "/")
    .replace(/^db:\/\/assets\//, "assets/")
    .replace(/^document:/, "")
    .replace(/^assets\//, "assets/")
    .toLowerCase();
}

export function isActiveDocumentNode(node: GraphNode, activeDocumentPath: string): boolean {
  const active = normalizeGraphPath(activeDocumentPath);
  if (!active) return true;
  if (node.kind === "document") {
    const nodePath = normalizeGraphPath(node.path || node.id);
    return nodePath === active || nodePath.endsWith(active) || active.endsWith(nodePath);
  }
  const namespace = normalizeGraphPath(node.namespace || "");
  return namespace.includes(`document:${active}`) || namespace.includes(active);
}

export function isAttentionNode(nodeId: string, context: GraphPresentationContext): boolean {
  return nodeId === context.selectedNodeId
    || Boolean(context.viewFocus?.focusNodeIds.includes(nodeId))
    || context.highlightedNodeIds.includes(nodeId)
    || context.referencedNodeIds.includes(nodeId)
    || context.searchResultIds.includes(nodeId)
    || context.recentImpactNodeIds.includes(nodeId);
}

function isDimNode(nodeId: string, context: GraphPresentationContext): boolean {
  return Boolean(context.viewFocus?.dimNodeIds?.includes(nodeId));
}

function isFocusEdge(edgeId: string, context: GraphPresentationContext): boolean {
  return Boolean(context.viewFocus?.focusEdgeIds.includes(edgeId));
}

function isSelectedIncidentEdge(edge: GraphEdge, context: GraphPresentationContext): boolean {
  return Boolean(context.selectedNodeId && (edge.source === context.selectedNodeId || edge.target === context.selectedNodeId));
}

export function isNodeVisibleForGraphMode(
  node: GraphNode,
  context: GraphPresentationContext,
): boolean {
  if (isAttentionNode(node.id, context)) return true;
  if (isDimNode(node.id, context)) return true;

  // impact 视角：只显示注意力节点
  const perspective = contextPerspective(context);
  if (perspective === "impact") return false;

  const allowed = PERSPECTIVE_NODES[perspective];
  if (allowed.size > 0 && !allowed.has(node.kind)) return false;

  // 代码视角：只显示用户项目脚本，过滤 Cocos 引擎内置脚本
  if (perspective === "code" && node.kind === "script") {
    const p = (node.path || node.id).toLowerCase();
    if (!p.includes("db://assets/") && !p.startsWith("assets/")) return false;
  }

  return true;
}

export function isEdgeVisibleForGraphMode(
  edge: GraphEdge,
  nodeById: Map<string, GraphNode>,
  context: GraphPresentationContext,
): boolean {
  const source = nodeById.get(edge.source);
  const target = nodeById.get(edge.target);
  if (!source || !target) return false;
  if (isSelectedIncidentEdge(edge, context)) return true;
  if (isFocusEdge(edge.id, context)) return true;

  // 选中节点的 belongsTo 边始终可见（场景树路径需要）
  const onAttentionPath = Boolean(context.selectedNodeId)
    && (isAttentionNode(edge.source, context) || isAttentionNode(edge.target, context));
  if (onAttentionPath && edge.kind === "belongsTo") return true;

  // impact 视角：显示涉及注意力节点的所有边
  const perspective = contextPerspective(context);
  if (perspective === "impact") {
    return isAttentionNode(edge.source, context)
      || isAttentionNode(edge.target, context)
      || isDimNode(edge.source, context)
      || isDimNode(edge.target, context);
  }

  const allowedEdges = PERSPECTIVE_EDGES[perspective];
  if (allowedEdges.size > 0 && !allowedEdges.has(edge.kind)) return false;

  if (!isNodeVisibleForGraphMode(source, context) || !isNodeVisibleForGraphMode(target, context)) return false;

  return true;
}

export function getNodeAttention(node: GraphNode, context: GraphPresentationContext): number {
  if (node.id === context.selectedNodeId) return 1;
  if (context.viewFocus?.focusNodeIds.includes(node.id)) return 0.96;
  if (context.referencedNodeIds.includes(node.id) || context.recentImpactNodeIds.includes(node.id)) return 0.92;
  if (context.searchResultIds.includes(node.id)) return 0.86;
  if (context.highlightedNodeIds.includes(node.id)) return 0.74;
  if (context.viewFocus?.dimNodeIds?.includes(node.id)) return 0.18;
  if (!isNodeVisibleForGraphMode(node, context)) return 0;

  let score = 0.34;
  if (node.kind === "document") score += 0.22;
  if (node.kind === "node") score += 0.10;
  if (node.kind === "component") score += 0.02;
  if (node.kind === "method") score -= 0.10;
  if (node.kind === "script") score += 0.02;
  if (node.kind === "asset") score -= 0.02;
  if (context.activeDocumentPath && isActiveDocumentNode(node, context.activeDocumentPath)) score += 0.06;
  return Math.max(0.08, Math.min(1, score));
}

export function getEdgeAttention(
  edge: GraphEdge,
  nodeById: Map<string, GraphNode>,
  context: GraphPresentationContext,
): number {
  if (!isEdgeVisibleForGraphMode(edge, nodeById, context)) return 0;
  if (isSelectedIncidentEdge(edge, context)) return 0.96;
  if (context.viewFocus?.focusEdgeIds.includes(edge.id)) return 0.98;
  const sourceAttention = isAttentionNode(edge.source, context);
  const targetAttention = isAttentionNode(edge.target, context);
  if (sourceAttention || targetAttention) return edge.kind === "belongsTo" ? 0.92 : 0.78;
  if (context.viewFocus?.dimNodeIds?.includes(edge.source) || context.viewFocus?.dimNodeIds?.includes(edge.target)) return 0.16;
  if (edge.kind === "belongsTo") return 0.62;
  if (edge.kind === "hasComp" || edge.kind === "typeOf") return 0.48;
  if (edge.kind === "refs") return 0.38;
  if (edge.kind === "calls" || edge.kind === "imports" || edge.kind === "triggers") return 0.32;
  return 0.28;
}
