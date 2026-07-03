/**
 * Hypergraph Batcher — progressive batch loading of large graphs.
 * Splits node ingestion across animation frames so the UI stays responsive.
 * Pure logic, no store imports — receives callbacks from the caller.
 */

import type { GraphNode, GraphEdge } from "../stores/graphStore";
import type { HypergraphEventData } from "../stores/eventStore";
import { normalizeHypergraphSnapshot } from "./hypergraph-normalize";

const BATCH_SIZE = 2000;

export interface HypergraphBatcherCallbacks {
  /** Write one batch of nodes + edges to the store. */
  onBatch: (nodes: GraphNode[], edges: GraphEdge[]) => void;
  /** Called when loading starts. */
  onStart: () => void;
  /** Called when loading finishes. */
  onDone: () => void;
}

export interface HypergraphBatcher {
  /** Start loading the given hypergraph data. Cancels any previous load. */
  push(data: HypergraphEventData): void;
  /** Start loading graph nodes/edges that were already projected for rendering. */
  pushGraph(nodes: GraphNode[], edges: GraphEdge[], totalNodeCount?: number, totalEdgeCount?: number): void;
  /** Cancel any in-progress load. */
  destroy(): void;
}

export function hypergraphToGraphModel(data: HypergraphEventData): {
  nodes: GraphNode[];
  edges: GraphEdge[];
  nodeCount: number;
  edgeCount: number;
  projectPath?: string;
} {
  const normalized = normalizeHypergraphSnapshot(data);
  const nodes: GraphNode[] = normalized.nodes.map((n) => ({
    id: n.id,
    label: n.label,
    kind: n.kind,
    path: n.originId || n.id,
    namespace: n.namespace || undefined,
  }));
  const edges: GraphEdge[] = normalized.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    kind: e.kind,
    ...(e.props && Object.keys(e.props).length > 0 ? { props: e.props } : {}),
  }));

  return {
    nodes,
    edges,
    nodeCount: normalized.nodeCount,
    edgeCount: normalized.edgeCount,
    projectPath: normalized.projectPath,
  };
}

export function createHypergraphBatcher(callbacks: HypergraphBatcherCallbacks): HypergraphBatcher {
  let rafId = 0;
  let cancelled = false;

  function push(data: HypergraphEventData): void {
    const graph = hypergraphToGraphModel(data);
    pushGraph(graph.nodes, graph.edges, graph.nodeCount, graph.edgeCount);
  }

  function pushGraph(allNodes: GraphNode[], allEdges: GraphEdge[], totalNodeCount = allNodes.length, totalEdgeCount = allEdges.length): void {
    // Cancel previous load and reset state
    destroy();
    cancelled = false;
    callbacks.onStart();
    console.log(`[view] Hypergraph totals: ${totalNodeCount} nodes, ${totalEdgeCount} edges; render ${allNodes.length} nodes, ${allEdges.length} edges (loading in batches...)`);

    let nodeOffset = 0;
    const loadedNodeIds = new Set<string>();
    const emittedEdgeIds = new Set<string>();
    const edgesByNode = new Map<string, GraphEdge[]>();
    for (const edge of allEdges) {
      const sourceEdges = edgesByNode.get(edge.source);
      if (sourceEdges) sourceEdges.push(edge);
      else edgesByNode.set(edge.source, [edge]);

      if (edge.target !== edge.source) {
        const targetEdges = edgesByNode.get(edge.target);
        if (targetEdges) targetEdges.push(edge);
        else edgesByNode.set(edge.target, [edge]);
      }
    }

    function nextBatch(): void {
      if (cancelled) return;

      // Current batch of nodes
      const nodeSlice = allNodes.slice(nodeOffset, nodeOffset + BATCH_SIZE);
      for (const n of nodeSlice) loadedNodeIds.add(n.id);

      // 只发本批新增的边（loadedNodeIds 单调增长会重复匹配，已发射的跳过）
      const edgeSlice: GraphEdge[] = [];
      for (const node of nodeSlice) {
        const incident = edgesByNode.get(node.id);
        if (!incident) continue;
        for (const edge of incident) {
          if (emittedEdgeIds.has(edge.id)) continue;
          if (!loadedNodeIds.has(edge.source) && !loadedNodeIds.has(edge.target)) continue;
          emittedEdgeIds.add(edge.id);
          edgeSlice.push(edge);
        }
      }

      callbacks.onBatch(nodeSlice, edgeSlice);

      nodeOffset += BATCH_SIZE;

      if (nodeOffset < allNodes.length) {
        rafId = requestAnimationFrame(nextBatch);
      } else {
        callbacks.onDone();
        console.log(`[view] Hypergraph batch loading complete: ${allNodes.length} nodes, ${allEdges.length} edges`);
      }
    }

    rafId = requestAnimationFrame(nextBatch);
  }

  function destroy(): void {
    cancelled = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  return { push, pushGraph, destroy };
}
