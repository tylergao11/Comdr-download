/**
 * Graph simulation — pure functions, Worker-compatible.
 * Ported from graph-simulation.ts. No DOM, no store, no side effects.
 *
 * Runs inside a Web Worker. Called by simulation-worker.ts.
 */
import {
  forceSimulation, forceLink, forceManyBody, forceCenter, forceCollide,
  type Simulation, type SimulationNodeDatum,
} from "d3-force";
import type { GraphNode, GraphEdge } from "../stores/graphStore";
import {
  KIND_TIER, NODE_SIZES, DEFAULT_NODE_SIZE,
  TIER_MAG_RANGE, TIER_BREATH,
  type NodeTier,
} from "../lib/color";

export interface SimNode extends SimulationNodeDatum {
  id: string; label: string; kind: string;
  tier: NodeTier; magnitude: number; connections: number;
  pulsePhase: number;
  birthTime: number;
  renderedX?: number; renderedY?: number;
}

export interface SimBuildResult {
  simNodes: SimNode[];
  sim: Simulation<SimNode, undefined>;
  edgeIndexMap: Map<string, { si: number; ti: number; kind: string }>;
  edgePhaseMap: Map<string, number>;
}

const SIM_RESTART_ALPHA = 0.15;
const ORBIT_FORCE_STRENGTH = 0.045;

export function hashUnit(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 10000) / 10000;
}

function relationDistance(source: SimNode, target: SimNode, kind: string): number {
  const sourceSize = (NODE_SIZES[source.kind] || DEFAULT_NODE_SIZE) * source.magnitude;
  const targetSize = (NODE_SIZES[target.kind] || DEFAULT_NODE_SIZE) * target.magnitude;
  const bodyClearance = (sourceSize + targetSize) * 0.72;
  switch (kind) {
    case "belongsTo":
      if (target.kind === "document" && source.kind === "script") return bodyClearance + 164;
      if (target.kind === "document") return bodyClearance + 188;
      if (target.kind === "script" && source.kind === "method") return bodyClearance + 118;
      return bodyClearance + 142;
    case "hasComp": return bodyClearance + 126;
    case "calls": case "triggers": return bodyClearance + 170;
    case "refs": case "imports": return bodyClearance + 150;
    default: return bodyClearance + 138;
  }
}

function orbitDistance(child: SimNode, parent: SimNode, siblingCount: number): number {
  const parentRadius = ((NODE_SIZES[parent.kind] || DEFAULT_NODE_SIZE) / 2) * parent.magnitude;
  const childRadius = ((NODE_SIZES[child.kind] || DEFAULT_NODE_SIZE) / 2) * child.magnitude;
  const crowdBonus = Math.min(72, Math.max(0, siblingCount - 2) * 18);
  if (parent.kind === "document" && child.kind === "script") return parentRadius + childRadius + 150 + crowdBonus;
  if (parent.kind === "document") return parentRadius + childRadius + 176 + crowdBonus;
  if (parent.kind === "script" && child.kind === "method") return parentRadius + childRadius + 108 + crowdBonus * 0.45;
  return parentRadius + childRadius + 132 + crowdBonus * 0.6;
}

export function computeTierMagnitudes(
  nodes: GraphNode[],
  edges: GraphEdge[],
): { mags: Map<string, number>; conn: Map<string, number> } {
  const conn = new Map<string, number>();
  for (const n of nodes) conn.set(n.id, 0);
  for (const e of edges) {
    conn.set(e.source, (conn.get(e.source) || 0) + 1);
    conn.set(e.target, (conn.get(e.target) || 0) + 1);
  }
  const tierMax = new Map<NodeTier, number>();
  for (const n of nodes) {
    const t = KIND_TIER[n.kind] || 4;
    tierMax.set(t, Math.max(tierMax.get(t) || 0, conn.get(n.id) || 0));
  }
  const mags = new Map<string, number>();
  for (const n of nodes) {
    const t = KIND_TIER[n.kind] || 4;
    const [lo, hi] = TIER_MAG_RANGE[t];
    const mc = tierMax.get(t) || 1;
    const c = conn.get(n.id) || 0;
    mags.set(n.id, lo + Math.sqrt(c / Math.max(mc, 1)) * (hi - lo));
  }
  return { mags, conn };
}

export function calcBreath(tier: NodeTier, phase: number, animTime: number): number {
  const bp = TIER_BREATH[tier];
  const t = ((animTime * 1000) % bp.period) / bp.period + phase;
  const p = ((t % 1) + 1) % 1;
  if (bp.hold) {
    if (p < 0.3) { const r = p / 0.3; return bp.amplitude * (r < 0.5 ? 2 * r * r : -1 + (4 - 2 * r) * r); }
    else if (p < 0.6) return bp.amplitude;
    else { const r = (p - 0.6) / 0.4; return bp.amplitude * (1 - r * r); }
  } else {
    if (p < 0.4) { const r = p / 0.4; return bp.amplitude * (r < 0.5 ? 2 * r * r : -1 + (4 - 2 * r) * r); }
    else { const r = (p - 0.4) / 0.6; const overshoot = r < 0.05 ? 0.05 * (1 - r / 0.05) : 0; return bp.amplitude * ((1 - r * r) + overshoot); }
  }
}

export function buildSimulation(
  nodes: GraphNode[],
  edges: GraphEdge[],
  oldSimNodes: SimNode[],
  animTime: number,
  canvasWidth: number,
  canvasHeight: number,
  hiddenKindIds: Set<string>,
): SimBuildResult {
  const visibleNodes = nodes.filter((n) => !hiddenKindIds.has(n.kind));
  const visibleNodeIds = new Set(visibleNodes.map((node) => node.id));
  const visibleEdges = edges.filter((edge) => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target));

  const { mags, conn: connCounts } = computeTierMagnitudes(visibleNodes, visibleEdges);

  const oldBirthTimes = new Map<string, number>();
  for (const sn of oldSimNodes) oldBirthTimes.set(sn.id, sn.birthTime);

  const oldPositions = new Map<string, { x: number; y: number }>();
  for (const sn of oldSimNodes) {
    oldPositions.set(sn.id, { x: sn.renderedX ?? sn.x!, y: sn.renderedY ?? sn.y! });
  }

  const cw = canvasWidth, ch = canvasHeight;
  const idToIdx = new Map<string, number>();
  const simNodes: SimNode[] = visibleNodes.map((n, i) => {
    idToIdx.set(n.id, i);
    const old = oldPositions.get(n.id);
    const nx = cw / 2 + (Math.random() - 0.5) * 200;
    const ny = ch / 2 + (Math.random() - 0.5) * 200;
    return {
      id: n.id, label: n.label, kind: n.kind, index: i,
      x: old ? old.x : nx,
      y: old ? old.y : ny,
      renderedX: old ? old.x : nx,
      renderedY: old ? old.y : ny,
      tier: KIND_TIER[n.kind] ?? 4,
      magnitude: mags.get(n.id) ?? 0.8,
      connections: connCounts.get(n.id) ?? 0,
      pulsePhase: Math.random() * Math.PI * 2,
      birthTime: oldBirthTimes.has(n.id)
        ? (oldBirthTimes.get(n.id)! <= 0 ? -1 : oldBirthTimes.get(n.id)!)
        : animTime,
    };
  });

  const links = visibleEdges.map(e => ({
    source: idToIdx.get(e.source) ?? -1,
    target: idToIdx.get(e.target) ?? -1,
    kind: e.kind,
  })).filter(l => l.source >= 0 && l.target >= 0);

  const parentToChildren = new Map<number, number[]>();
  const orbitTargets = new Map<number, { parentIdx: number; order: number; total: number }>();
  for (const l of links) {
    if (l.kind !== "belongsTo") continue;
    if (!parentToChildren.has(l.target)) parentToChildren.set(l.target, []);
    parentToChildren.get(l.target)!.push(l.source);
  }
  for (const [parentIdx, children] of parentToChildren) {
    children.sort((a, b) => simNodes[a].id.localeCompare(simNodes[b].id));
    for (let order = 0; order < children.length; order++) {
      orbitTargets.set(children[order], { parentIdx, order, total: children.length });
    }
  }

  const edgeIndexMap = new Map<string, { si: number; ti: number; kind: string }>();
  const edgePhaseMap = new Map<string, number>();
  for (const e of visibleEdges) {
    const si = idToIdx.get(e.source), ti = idToIdx.get(e.target);
    if (si != null && ti != null && si >= 0 && ti >= 0) {
      edgeIndexMap.set(e.id, { si, ti, kind: e.kind });
      edgePhaseMap.set(e.id, Math.random() * Math.PI * 2);
    }
  }

  function orbitForce(alpha_: number): void {
    const strength = ORBIT_FORCE_STRENGTH * alpha_;
    for (const [childIdx, slot] of orbitTargets) {
      const child = simNodes[childIdx];
      const parent = simNodes[slot.parentIdx];
      if (!child || !parent) continue;
      const phase = hashUnit(`${parent.id}:${child.id}`) * Math.PI * 2;
      const fan = slot.total <= 1 ? 0 : (slot.order / slot.total) * Math.PI * 2;
      const breathing = Math.sin((animTime + phase) * 0.22) * 0.08;
      const angle = fan + phase * 0.23 + breathing;
      const radius = orbitDistance(child, parent, slot.total) * (0.92 + hashUnit(child.id) * 0.18);
      const targetX = parent.x! + Math.cos(angle) * radius;
      const targetY = parent.y! + Math.sin(angle) * radius * 0.82;
      child.vx = (child.vx || 0) + (targetX - child.x!) * strength;
      child.vy = (child.vy || 0) + (targetY - child.y!) * strength;
    }
  }

  const sim = forceSimulation<SimNode>(simNodes)
    .force("link", forceLink<SimNode, typeof links[0]>(links).distance(l => {
      const source = typeof l.source === "number" ? simNodes[l.source] : l.source as SimNode;
      const target = typeof l.target === "number" ? simNodes[l.target] : l.target as SimNode;
      return relationDistance(source, target, l.kind);
    }).strength(l => l.kind === "belongsTo" ? 0.50 : 0.28))
    .force("charge", forceManyBody().strength(d => -360 - (d as SimNode).connections * 12).theta(0.9))
    .force("center", forceCenter(cw / 2, ch / 2).strength(0.03))
    .force("orbit", orbitForce)
    .force("collision", forceCollide<SimNode>().radius(d => {
      const br = (NODE_SIZES[(d as SimNode).kind] || DEFAULT_NODE_SIZE) / 2;
      return br * (d as SimNode).magnitude + 16;
    }));
  sim.alphaDecay(0.05).alpha(SIM_RESTART_ALPHA);

  return { simNodes, sim, edgeIndexMap, edgePhaseMap };
}
