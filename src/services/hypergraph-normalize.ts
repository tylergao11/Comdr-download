import type { HypergraphEventData } from "../stores/eventStore";

type RawNode = Record<string, unknown>;
type RawEdge = Record<string, unknown>;

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function normalizeHypergraphSnapshot(snapshot: HypergraphEventData | Record<string, unknown>): HypergraphEventData {
  const rawNodes = Array.isArray(snapshot.nodes) ? snapshot.nodes as RawNode[] : [];
  const rawEdges = Array.isArray(snapshot.edges) ? snapshot.edges as RawEdge[] : [];

  const nodes = rawNodes.map((node) => {
    const id = str(node.id);
    return {
      id,
      label: str(node.label ?? node.l, id),
      kind: str(node.kind ?? node.k, "node"),
      namespace: str(node.namespace ?? node.n),
      originId: str(node.originId ?? node.o, id),
    };
  }).filter((node) => node.id);

  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = rawEdges.map((edge, index) => {
    const source = str(edge.source ?? edge.s);
    const target = str(edge.target ?? edge.t);
    const kind = str(edge.kind ?? edge.k, "refs");
    const props = edge.props ?? edge.p;
    return {
      id: str(edge.id, `edge:${kind}:${source}:${target}:${index}`),
      source,
      target,
      kind,
      ...(props && typeof props === "object" ? { props: props as Record<string, unknown> } : {}),
    };
  }).filter((edge) => edge.source && edge.target && nodeIds.has(edge.source) && nodeIds.has(edge.target));

  return {
    ...(str(snapshot.schema) ? { schema: str(snapshot.schema) } : {}),
    ...(str(snapshot.projectHash) ? { projectHash: str(snapshot.projectHash) } : {}),
    ...(str(snapshot.projectPath) ? { projectPath: str(snapshot.projectPath) } : {}),
    nodes,
    edges,
    nodeCount: typeof snapshot.nodeCount === "number" ? snapshot.nodeCount : nodes.length,
    edgeCount: typeof snapshot.edgeCount === "number" ? snapshot.edgeCount : edges.length,
    builtAt: str(snapshot.builtAt, ""),
  };
}
