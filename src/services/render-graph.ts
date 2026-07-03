import type { HypergraphEventData } from "../stores/eventStore";
import type { GraphEdge, GraphNode } from "../stores/graphStore";
import {
  DEFAULT_RENDER_NODE_BUDGET,
  buildFullGraphIndex,
  projectInitialGraph,
} from "./graph-projection";
import { hypergraphToGraphModel } from "./hypergraph-loader";

export interface OverviewRenderGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  nodeCount: number;
  edgeCount: number;
  projectPath?: string;
  renderGraph: {
    budget: {
      nodes: number;
      edges: number;
    };
    hiddenNodeCount: number;
    hiddenEdgeCount: number;
  };
}

export function buildOverviewRenderGraph(
  source: HypergraphEventData,
  nodeBudget = DEFAULT_RENDER_NODE_BUDGET,
): OverviewRenderGraph {
  const graph = hypergraphToGraphModel(source);
  const index = buildFullGraphIndex(graph.nodes, graph.edges);
  const projection = projectInitialGraph(index, nodeBudget);

  return {
    nodes: projection.nodes,
    edges: projection.edges,
    nodeCount: graph.nodeCount,
    edgeCount: graph.edgeCount,
    projectPath: graph.projectPath,
    renderGraph: {
      budget: {
        nodes: nodeBudget,
        edges: graph.edgeCount,
      },
      hiddenNodeCount: projection.hiddenNodeCount,
      hiddenEdgeCount: projection.hiddenEdgeCount,
    },
  };
}
