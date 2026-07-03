import { panToNode } from "../renderer/PixiGraphEngine";
import { useGraphStore, type GraphNode } from "../stores/graphStore";

const GRAPH_LOCATE_DELAY_MS = 80;

function matchesGraphNode(node: GraphNode, target: string): boolean {
  return node.id === target
    || node.path === target
    || node.id === `node:${target}`
    || node.path === `node:${target}`
    || node.id.endsWith(`:${target}`)
    || node.path.endsWith(`:${target}`);
}

export function selectGraphNodeByExternalId(rawId: string): string | null {
  const target = rawId.trim();
  if (!target) return null;

  const graph = useGraphStore.getState();
  const searchNodes = graph.fullNodes.length > 0 ? graph.fullNodes : graph.nodes;
  const node = searchNodes.find((candidate) => matchesGraphNode(candidate, target));
  if (!node) return null;

  graph.materializeNode(node.id);
  graph.selectNode(node.id);
  return node.id;
}

export function panToSelectedGraphNode(nodeId: string): void {
  window.setTimeout(() => panToNode(nodeId), GRAPH_LOCATE_DELAY_MS);
}
