/**
 * PixiGraphEngine — WebGL-powered graph renderer.
 * Replaces initGraphEngine / destroyGraphEngine from GraphCanvas.tsx.
 */
import { Application, Container } from "pixi.js";
import { useGraphStore, autoHighlightIds, type GraphNode, type GraphEdge } from "../stores/graphStore";
import { useDocumentStore } from "../stores/documentStore";
import {
  getEdgeAttention,
  getNodeAttention,
  isEdgeVisibleForGraphMode,
  isNodeVisibleForGraphMode,
  type GraphPresentationContext,
} from "../services/graph-presentation";
import { workerBridge } from "../simulation/worker-bridge";
import { NodeLayer } from "./NodeLayer";
import { EdgeLayer } from "./EdgeLayer";
import { LabelLayer } from "./LabelLayer";
import { buildStarTextures } from "./StarTextureAtlas";
import { ViewportCuller } from "./ViewportCuller";
import { InteractionManager } from "./InteractionManager";
import { SceneDirector, type SceneState } from "./SceneDirector";

import { BloomEffect } from "./effects/BloomFilter";
import { OrbitRings } from "./effects/OrbitRing";
import { StarFlare } from "./effects/StarFlare";

import { displayModeFromZoom, HIDDEN_NODE_KINDS, EDGE_ALPHA, isEdgeVisibleInMode, modeAlphaFactor, NODE_COLORS, DEFAULT_NODE_COLOR } from "../lib/color";
import { getRenderQuality, type RenderQuality } from "../lib/render-quality";

// ── Constants ──
const ZOOM_MIN = 0.15, ZOOM_MAX = 6;
const POSITION_LERP = 0.28;
const PAN_LERP = 0.08;
const RENDER_DPR_MAX = 1.75;
const STANDARD_RENDER_DPR_MAX = 1;
const PANORAMA_LABEL_ZOOM_MIN = 1.35;
const CULLER_REBUILD_INTERVAL = 4;
const STANDARD_CULLER_REBUILD_INTERVAL = 8;
const MAX_FOCUS_LABELS = 48;
const MAX_EXPLORE_LABELS = 30;
const STANDARD_MAX_FOCUS_LABELS = 20;
const STANDARD_MAX_EXPLORE_LABELS = 12;
const STANDARD_MAX_VISIBLE_NODES = 900;
const STANDARD_MAX_VISIBLE_EDGES = 1200;
const FOCUS_CLUSTER_ZOOM_SCALE = 1.55;
const KIND_TIER_MAP: Record<string, number> = { document: 1, script: 2, node: 3, component: 3, asset: 3, method: 4 };
const NODE_RADIUS_MAP: Record<string, number> = { document: 52, script: 38, node: 28, component: 26, method: 18, asset: 16 };

// ── Module state ──
let app: Application | null = null;
let containerEl: HTMLElement | null = null;
let graphRootEl: HTMLElement | null = null;
let resizeObserver: ResizeObserver | null = null;
let nodeLayer: NodeLayer | null = null;
let edgeLayer: EdgeLayer | null = null;
let labelLayer: LabelLayer | null = null;
let culler: ViewportCuller | null = null;
let interaction: InteractionManager | null = null;
let director: SceneDirector | null = null;
let stageContainer: Container | null = null;

// Effect layers
let bloomEffect: BloomEffect | null = null;
let orbitRings: OrbitRings | null = null;
let starFlare: StarFlare | null = null;
let panX = 0, panY = 0, zoom = 1;
let panTargetX = 0, panTargetY = 0, zoomTarget = 1;
let isPanningToTarget = false;
let cameraMotionEpoch = 0;
let velocityX = 0, velocityY = 0;
let dpr = 1;
let renderQuality: RenderQuality = "enhanced";
let animTime = 0;
let prevZoomForMode = 1;
let renderFrame = 0;
let lastCullerBuildFrame = -999;

interface SimNodeLocal {
  id: string; label: string; kind: string;
  path: string; namespace?: string;
  x: number; y: number; renderedX: number; renderedY: number;
  tier: number; magnitude: number;
  pulsePhase: number; birthTime: number;
}
let simNodes: SimNodeLocal[] = [];
let edgeList: Array<{ id: string; si: number; ti: number; kind: string }> = [];
let edgePhaseMap = new Map<string, number>();
let nodeToEdges = new Map<number, number[]>(); // nodeIndex → edge indices
let storeNodeById = new Map<string, GraphNode>();
let storeEdgeById = new Map<string, GraphEdge>();
let unsubStore: (() => void) | null = null;
let prevNL = 0, prevEL = 0, prevRevision = 0, prevLoading = false;

function nodeRadius(kind: string): number { return NODE_RADIUS_MAP[kind] || 26; }
function kindTier(kind: string): number { return KIND_TIER_MAP[kind] || 4; }

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function isSelectedIncidentEdge(edge: { source: string; target: string }, selectedId: string | null): boolean {
  return Boolean(selectedId && (edge.source === selectedId || edge.target === selectedId));
}

function occupiedRightPad(selector: string, cw: number): number | null {
  const el = document.querySelector(selector);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return Math.max(0, Math.ceil(cw - rect.left + 40));
}

function occupiedLeftPad(selector: string): number | null {
  const el = document.querySelector(selector);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return Math.max(0, Math.ceil(rect.right + 40));
}

function computeFocusViewport(cw: number, ch: number, options: { reserveDetail?: boolean } = {}): {
  safeW: number;
  safeH: number;
  safeCenterX: number;
  safeCenterY: number;
} {
  const leftPad = Math.max(130, occupiedLeftPad(".scene-tree-panel") ?? 0);
  const detailPad = occupiedRightPad(".scene-detail-panel", cw);
  const reserveDetailPad = options.reserveDetail ? Math.max(420, Math.round(cw * 0.40)) : 120;
  const rightPad = Math.max(120, detailPad ?? reserveDetailPad);
  const topPad = 116;
  const bottomPad = document.querySelector(".dsl-panel") ? 330 : 150;
  const safeW = Math.max(360, cw - leftPad - rightPad);
  const safeH = Math.max(300, ch - topPad - bottomPad);
  const safeCenterX = leftPad + safeW / 2;
  const safeCenterY = topPad + safeH / 2;
  return { safeW, safeH, safeCenterX, safeCenterY };
}

function buildPresentationContext(gs: ReturnType<typeof useGraphStore.getState>): GraphPresentationContext {
  const doc = useDocumentStore.getState();
  return {
    perspective: gs.perspective,
    selectedNodeId: gs.selectedNodeId,
    highlightedNodeIds: autoHighlightIds(gs),
    referencedNodeIds: gs.referencedNodeIds,
    searchResultIds: gs.searchResults.map((node) => node.id),
    activeDocumentPath: doc.docPath,
    recentImpactNodeIds: doc.recentImpactNodeIds,
    viewFocus: gs.viewFocus,
  };
}

function currentInteractiveNodeIds(): Set<string> | null {
  const gs = useGraphStore.getState();
  if (!gs.selectedNodeId) return null;
  return new Set([
    gs.selectedNodeId,
    ...autoHighlightIds(gs),
    ...gs.answerFocusNodeIds,
    ...gs.referencedNodeIds,
  ]);
}

function syncStoreModelMaps(nodes: GraphNode[], edges: GraphEdge[]): void {
  storeNodeById = new Map(nodes.map((node) => [node.id, node]));
  storeEdgeById = new Map(edges.map((edge) => [edge.id, edge]));
}

function cancelCameraMotion(): void {
  if (isPanningToTarget) {
    isPanningToTarget = false;
    panTargetX = panX;
    panTargetY = panY;
    zoomTarget = zoom;
  }
  cameraMotionEpoch++;
  velocityX = 0;
  velocityY = 0;
}

// ══════════════════════════════════════════════════════════════
// Public API
// ══════════════════════════════════════════════════════════════

export async function initPixiEngine(container: HTMLElement): Promise<void> {
  console.log("[PixiEngine] init start, container:", container.clientWidth, "x", container.clientHeight);
  try {
  const rect = container.getBoundingClientRect();
  console.log("[PixiEngine] rect:", rect.width, "x", rect.height);
  renderQuality = getRenderQuality();
  dpr = Math.min(window.devicePixelRatio || 1, renderQuality === "standard" ? STANDARD_RENDER_DPR_MAX : RENDER_DPR_MAX);

  panX = 0; panY = 0; zoom = 1; prevZoomForMode = 1;
  velocityX = 0; velocityY = 0;
  animTime = 0;
  isPanningToTarget = false;
  simNodes = []; edgeList = []; edgePhaseMap.clear(); nodeToEdges.clear();
  storeNodeById.clear(); storeEdgeById.clear();
  containerEl = container;
  graphRootEl = container.closest(".hypergraph") as HTMLElement | null;

  console.log("[PixiEngine] creating Application...");
  app = new Application();
  console.log("[PixiEngine] Application created, calling init...");
  await app.init({
    resizeTo: container,
    antialias: renderQuality !== "standard",
    resolution: dpr,
    backgroundColor: 0x000000,
    backgroundAlpha: 0,
    preference: "webgl",
  });
  app.ticker.maxFPS = renderQuality === "standard" ? 30 : 0;
  console.log("[PixiEngine] app.init done, canvas:", app.canvas.width, "x", app.canvas.height);
  container.appendChild(app.canvas as HTMLCanvasElement);
  Object.assign(app.canvas.style, { position: "absolute", top: "0", left: "0", width: "100%", height: "100%", background: "transparent" });

  stageContainer = new Container();
  (stageContainer as any).eventMode = "none";
  app.stage.addChild(stageContainer);
  (app.stage as any).eventMode = "none";

  // Create layers (back → front order)
  nodeLayer = new NodeLayer(30000);

  // Build star textures and inject into NodeLayer
  const starTextures = buildStarTextures();
  for (const [kind, tex] of starTextures) {
    nodeLayer.setTexture(kind, tex);
  }

  edgeLayer = new EdgeLayer();
  orbitRings = new OrbitRings();
  starFlare = new StarFlare();
  labelLayer = new LabelLayer(container);
  culler = new ViewportCuller(renderQuality === "standard" ? 280 : 200);
  director = new SceneDirector();
  bloomEffect = new BloomEffect();

  // Main graph layers
  stageContainer.addChild(edgeLayer.container);
  stageContainer.addChild(nodeLayer.container);
  stageContainer.addChild(orbitRings.graphics);
  stageContainer.addChild(starFlare.graphics);

  // BloomEffect currently only gates the explicit glow layers. Do not attach a
  // shim object to Pixi's filter pipeline; Pixi v8 expects real Filter objects.

  interaction = new InteractionManager(app.canvas as HTMLCanvasElement, {
    onPan: (dx, dy) => {
      cancelCameraMotion();
      panX += dx;
      panY += dy;
    },
    onZoom: (factor, ox, oy) => {
      cancelCameraMotion();
      const nextZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom * factor));
      const appliedFactor = zoom > 0 ? nextZoom / zoom : 1;
      zoom = nextZoom;
      panX = ox - (ox - panX) * appliedFactor;
      panY = oy - (oy - panY) * appliedFactor;
    },
    onDragVelocity: (vx, vy) => {
      if (isPanningToTarget) cancelCameraMotion();
      velocityX = vx;
      velocityY = vy;
    },
    getHoveredId: (mx, my) => {
      const wx = (mx - panX) / zoom, wy = (my - panY) / zoom;
      if (!culler) return null;
      const interactiveIds = currentInteractiveNodeIds();
      const cs = culler.queryPoint(wx, wy, 50);
      for (let i = cs.length - 1; i >= 0; i--) {
        const n = simNodes[cs[i]]; if (!n) continue;
        if (interactiveIds && !interactiveIds.has(n.id)) continue;
        const r = (nodeRadius(n.kind) / 2) * n.magnitude + 3;
        const dx = wx - (n.renderedX ?? n.x), dy = wy - (n.renderedY ?? n.y);
        if (dx * dx + dy * dy < r * r) return n.id;
      }
      return null;
    },
    onClick: (nodeId) => {
      const st = useGraphStore.getState();
      if (nodeId) {
        if (nodeId !== st.selectedNodeId) st.selectNode(nodeId);
        panToNode(nodeId);
      } else if (!nodeId && st.selectedNodeId) {
        st.selectNode(null);
      }
    },
    getNodeAt: (mx, my) => {
      const wx = (mx - panX) / zoom, wy = (my - panY) / zoom;
      if (!culler) return null;
      const interactiveIds = currentInteractiveNodeIds();
      const cs = culler.queryPoint(wx, wy, 50);
      for (let i = cs.length - 1; i >= 0; i--) {
        const n = simNodes[cs[i]]; if (!n) continue;
        if (interactiveIds && !interactiveIds.has(n.id)) continue;
        const r = (nodeRadius(n.kind) / 2) * n.magnitude + 3;
        const dx = wx - (n.renderedX ?? n.x), dy = wy - (n.renderedY ?? n.y);
        if (dx * dx + dy * dy < r * r) return { id: n.id, label: n.label, path: n.id, kind: n.kind };
      }
      return null;
    },
  });

  workerBridge.start();
  console.log("[PixiEngine] workerBridge started — worker:", workerBridge.stable);
  workerBridge.onEvent((ev) => {
    if (ev.type === "positions") {
      const pos = ev.data;
      for (let i = 0; i < simNodes.length && i * 2 + 1 < pos.length; i++) {
        simNodes[i].x = pos[i * 2];
        simNodes[i].y = pos[i * 2 + 1];
      }
      // 收到新位置 → 模拟仍在运行
      if (useGraphStore.getState().simStable) {
        useGraphStore.getState().setSimStable(false);
      }
    } else if (ev.type === "stable") {
      useGraphStore.getState().setSimStable(true);
    } else if (ev.type === "error") {
      console.error("[PixiEngine] worker error — forcing simStable=true as fallback:", ev.message);
      // Worker crashed — force the graph out of settling state.
      useGraphStore.getState().setSimStable(true);
    }
  });

  const st0 = useGraphStore.getState();
  prevNL = st0.nodes.length; prevEL = st0.edges.length; prevRevision = st0.graphRevision; prevLoading = st0.isLoading;
  unsubStore = useGraphStore.subscribe((s) => {
    const revisionChanged = s.graphRevision !== prevRevision;
    if (s.isLoading) {
      if (!prevLoading) {
        prevLoading = true;
        useGraphStore.getState().setSimStable(false);
      }
      if (revisionChanged || s.nodes.length !== prevNL || s.edges.length !== prevEL) {
        prevNL = s.nodes.length; prevEL = s.edges.length; prevRevision = s.graphRevision;
        // Sync sim state with store: remove stale, add new — ID-based, count-agnostic.
        // 不重启模拟，避免分帧加载时每批都销毁重建导致卡顿。
        syncSimState(s.nodes, s.edges);
      }
      return;
    }
    const changed = (prevLoading && !s.isLoading) || revisionChanged || s.nodes.length !== prevNL || s.edges.length !== prevEL;
    if (changed) {
      prevNL = s.nodes.length; prevEL = s.edges.length; prevRevision = s.graphRevision; prevLoading = false;
      rebuildFromStore(s.nodes, s.edges);
    }
  });
  if (st0.nodes.length > 0) rebuildFromStore(st0.nodes, st0.edges);

  resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.contentRect.width > 0 && entry.contentRect.height > 0)
        workerBridge.recenter(entry.contentRect.width, entry.contentRect.height);
    }
  });
  resizeObserver.observe(container);

  console.log("[PixiEngine] layers created, starting worker bridge...");
  app.ticker.add(tickerUpdate);
  console.log("[PixiEngine] init complete OK");
  } catch (err) {
    console.error("[PixiGraphEngine] init failed:", err);
    throw err;
  }
}

export function destroyPixiEngine(): void {
  // Remove canvas from DOM before destroying app
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = app?.canvas as HTMLCanvasElement | undefined || null;
  } catch {
    canvas = null;
  }
  if (containerEl && canvas && containerEl.contains(canvas)) containerEl.removeChild(canvas);
  unsubStore?.(); unsubStore = null;
  resizeObserver?.disconnect(); resizeObserver = null;
  workerBridge.stop();
  app?.ticker.remove(tickerUpdate);
  nodeLayer?.destroy(); edgeLayer?.destroy(); labelLayer?.destroy();
  interaction?.destroy();
  bloomEffect?.destroy(); bloomEffect = null;
  orbitRings = null; starFlare = null;
  if (app) { try { app.destroy(true, { children: true }); } catch (_) {} app = null; }
  stageContainer = null;
  nodeLayer = null; edgeLayer = null; labelLayer = null;
  culler = null; interaction = null; director = null;
  containerEl = null;
  graphRootEl = null;
  simNodes = []; edgeList = [];
  storeNodeById.clear(); storeEdgeById.clear();
  prevRevision = 0;
  cameraMotionEpoch++;
}

function panToNodeInternal(nodeId: string, scheduleLayoutPass: boolean, expectedMotionEpoch?: number): void {
  if (expectedMotionEpoch != null && expectedMotionEpoch !== cameraMotionEpoch) return;
  const idx = simNodes.findIndex(n => n.id === nodeId);
  if (idx < 0) return;

  const cw = ((app?.canvas as HTMLCanvasElement)?.width ?? 800) / dpr;
  const ch = ((app?.canvas as HTMLCanvasElement)?.height ?? 600) / dpr;

  const selected = simNodes[idx];
  const sx = selected.renderedX ?? selected.x;
  const sy = selected.renderedY ?? selected.y;

  const { safeW, safeH } = computeFocusViewport(cw, ch, { reserveDetail: true });
  // 居中目标：展开栏已经收窄，选中节点和包围盒中心直接落在屏幕中线。
  const targetScreenX = cw * 0.5;
  const targetScreenY = ch * 0.5;

  // ── 1. 选中节点自身 zoom 下限（节点不能小到看不见）──
  const nodeR = nodeRadius(selected.kind) * (selected.magnitude || 0.9);
  const viewportMinor = Math.min(safeW, safeH);
  const nodeZoomFloor = (viewportMinor * 0.10) / Math.max(nodeR * 2, 1);
  const nodeZoomCeil = (viewportMinor * 0.30) / Math.max(nodeR * 2, 1);

  // ── 2. 连通子图包围盒（选中节点 + 所有直接邻居）──
  let minX = sx, maxX = sx, minY = sy, maxY = sy;
  let neighborCount = 0;
  for (const e of storeEdgeById.values()) {
    if (e.source !== nodeId && e.target !== nodeId) continue;
    const otherId = e.source === nodeId ? e.target : e.source;
    const n = simNodes.find(n => n.id === otherId);
    if (!n) continue;
    neighborCount++;
    const nx = n.renderedX ?? n.x;
    const ny = n.renderedY ?? n.y;
    if (nx < minX) minX = nx;
    if (nx > maxX) maxX = nx;
    if (ny < minY) minY = ny;
    if (ny > maxY) maxY = ny;
  }

  // 包围盒中心（无邻居时 = 选中节点自身）
  const bbCenterX = (minX + maxX) / 2;
  const bbCenterY = (minY + maxY) / 2;

  // 边距随邻居数缩放
  const padBase = neighborCount <= 2 ? 80 : neighborCount <= 6 ? 120 : 180;
  const padRatio = neighborCount <= 2 ? 0.10 : neighborCount <= 6 ? 0.14 : 0.18;
  const spreadX = maxX - minX || 0;
  const spreadY = maxY - minY || 0;
  const bbW = spreadX + (padBase + spreadX * padRatio) * 2;
  const bbH = spreadY + (padBase + spreadY * padRatio) * 2;

  // ── 3. zoom：适配包围盒，受节点 floor/ceil 钳位 ──
  let targetZoom: number;
  if (neighborCount > 0) {
    const fitZoom = Math.min(safeW / Math.max(bbW, 1), safeH / Math.max(bbH, 1), 3.5) * FOCUS_CLUSTER_ZOOM_SCALE;
    targetZoom = Math.max(nodeZoomFloor, fitZoom);
  } else {
    targetZoom = Math.max(nodeZoomFloor, Math.min(nodeZoomCeil, (viewportMinor * 0.18) / Math.max(nodeR * 2, 1)));
  }

  // ── 4. 平移：包围盒中心 → 屏幕 (50%, 50%) ──
  panTargetX = targetScreenX - bbCenterX * targetZoom;
  panTargetY = targetScreenY - bbCenterY * targetZoom;
  zoomTarget = Math.max(0.5, Math.min(ZOOM_MAX, targetZoom));
  isPanningToTarget = true;

  if (scheduleLayoutPass && typeof window !== "undefined") {
    const motionEpoch = ++cameraMotionEpoch;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => panToNodeInternal(nodeId, false, motionEpoch));
    });
  }
}

export function panToNode(nodeId: string): void {
  panToNodeInternal(nodeId, true);
}

export function zoomToFit(): void {
  if (simNodes.length === 0) return;
  const cw = ((app?.canvas as HTMLCanvasElement)?.width ?? 800) / dpr;
  const ch = ((app?.canvas as HTMLCanvasElement)?.height ?? 600) / dpr;
  const { safeW, safeH, safeCenterX, safeCenterY } = computeFocusViewport(cw, ch);
  let mx = -Infinity, Mx = Infinity, my = -Infinity, My = Infinity;
  for (const n of simNodes) { if (n.x < Mx) Mx = n.x; if (n.x > mx) mx = n.x; if (n.y < My) My = n.y; if (n.y > my) my = n.y; }
  const rx = mx - Mx || 1, ry = my - My || 1;
  const fz = Math.min(safeW / rx, safeH / ry, 2.5) * 0.85;
  panTargetX = safeCenterX - (Mx + mx) / 2 * fz;
  panTargetY = safeCenterY - (My + my) / 2 * fz;
  zoomTarget = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, fz));
  isPanningToTarget = true;
}

export function getNodeScreenPosition(nodeId: string): { x: number; y: number } | null {
  const n = simNodes.find(n => n.id === nodeId);
  if (!n) return null;
  return { x: (n.renderedX ?? n.x) * zoom + panX, y: (n.renderedY ?? n.y) * zoom + panY };
}

// ══════════════════════════════════════════════════════════════
// Internal
// ══════════════════════════════════════════════════════════════

function rebuildFromStore(nodes: GraphNode[], edges: GraphEdge[]): void {
  const cw = ((app?.canvas as HTMLCanvasElement)?.width ?? 800) / dpr;
  const ch = ((app?.canvas as HTMLCanvasElement)?.height ?? 600) / dpr;
  syncStoreModelMaps(nodes, edges);
  useGraphStore.getState().setSimStable(false);
  workerBridge.build(nodes, edges, cw, ch, [...HIDDEN_NODE_KINDS]);

  const idToIdx = new Map<string, number>();
  const visible = nodes.filter(n => !HIDDEN_NODE_KINDS.has(n.kind));
  simNodes = visible.map((n, i) => {
    idToIdx.set(n.id, i);
    return {
      id: n.id, label: n.label, kind: n.kind,
      path: n.path,
      namespace: n.namespace,
      x: cw / 2 + (Math.random() - 0.5) * 200,
      y: ch / 2 + (Math.random() - 0.5) * 200,
      renderedX: cw / 2 + (Math.random() - 0.5) * 200,
      renderedY: ch / 2 + (Math.random() - 0.5) * 200,
      tier: kindTier(n.kind), magnitude: 0.9,
      pulsePhase: Math.random() * Math.PI * 2, birthTime: -1,
    };
  });

  // Build edgeList + nodeToEdges adjacency
  edgeList = []; edgePhaseMap.clear(); nodeToEdges.clear();
  const visEdges = edges.filter(e => idToIdx.has(e.source) && idToIdx.has(e.target));
  for (const e of visEdges) {
    const si = idToIdx.get(e.source), ti = idToIdx.get(e.target);
    if (si == null || ti == null) continue;
    const ei = edgeList.length;
    edgeList.push({ id: e.id, si, ti, kind: e.kind });
    edgePhaseMap.set(e.id, Math.random() * Math.PI * 2);
    for (const ni of [si, ti]) {
      let adj = nodeToEdges.get(ni);
      if (!adj) { adj = []; nodeToEdges.set(ni, adj); }
      adj.push(ei);
    }
  }

  culler?.buildGrid(simNodes.map(n => ({ x: n.renderedX ?? n.x, y: n.renderedY ?? n.y })));
  lastCullerBuildFrame = renderFrame;
  nodeLayer?.setNodes(simNodes.map(n => ({ id: n.id, kind: n.kind, tier: n.tier, magnitude: n.magnitude })));
  director?.reset();
}

/** Sync simNodes/edgeList with store state during progressive loading. ID-based, decoupled from count. */
function syncSimState(allNodes: GraphNode[], allEdges: GraphEdge[]): void {
  const cw = ((app?.canvas as HTMLCanvasElement)?.width ?? 800) / dpr;
  const ch = ((app?.canvas as HTMLCanvasElement)?.height ?? 600) / dpr;
  syncStoreModelMaps(allNodes, allEdges);
  const storeVis = allNodes.filter(n => !HIDDEN_NODE_KINDS.has(n.kind));

  // ── Nodes: remove stale, add new ──
  const storeVisIds = new Set(storeVis.map(n => n.id));
  const simIds = new Set(simNodes.map(n => n.id));
  let removed = false;
  for (const sid of simIds) { if (!storeVisIds.has(sid)) { removed = true; break; } }

  if (removed) {
    simNodes = simNodes.filter(n => storeVisIds.has(n.id));
  }
  const newNodes = storeVis.filter(n => !simIds.has(n.id));
  if (newNodes.length > 0) {
    const total = simNodes.length + newNodes.length;
    const cols = Math.ceil(Math.sqrt(total * (cw / Math.max(ch, 1))));
    const cellW = cw / Math.max(cols, 1);
    const cellH = cellW * 0.72;
    for (let j = 0; j < newNodes.length; j++) {
      const gi = simNodes.length + j;
      const col = gi % cols, row = Math.floor(gi / cols);
      simNodes.push({
        id: newNodes[j].id, label: newNodes[j].label, kind: newNodes[j].kind,
        path: newNodes[j].path,
        namespace: newNodes[j].namespace,
        x: cellW * (col + 0.5), y: cellH * (row + 0.5),
        renderedX: cellW * (col + 0.5), renderedY: cellH * (row + 0.5),
        tier: kindTier(newNodes[j].kind), magnitude: 0.9,
        pulsePhase: Math.random() * Math.PI * 2, birthTime: animTime,
      });
    }
  }

  const idToIdx = new Map<string, number>();
  for (let i = 0; i < simNodes.length; i++) idToIdx.set(simNodes[i].id, i);
  const renderableEdges = allEdges.filter((edge) => idToIdx.has(edge.source) && idToIdx.has(edge.target));
  const currentEdgeIds = new Set(edgeList.map((edge) => edge.id));
  let edgesChanged = currentEdgeIds.size !== renderableEdges.length;
  if (!edgesChanged) {
    for (const edge of renderableEdges) {
      if (!currentEdgeIds.has(edge.id)) {
        edgesChanged = true;
        break;
      }
    }
  }

  // ── Edges: rebuild if nodes or edge identity changed ──
  if (removed || newNodes.length > 0 || edgesChanged) {
    edgeList = []; edgePhaseMap.clear(); nodeToEdges.clear();
    for (const e of renderableEdges) {
      const si = idToIdx.get(e.source), ti = idToIdx.get(e.target);
      if (si == null || ti == null) continue;
      const ei = edgeList.length;
      edgeList.push({ id: e.id, si, ti, kind: e.kind });
      edgePhaseMap.set(e.id, Math.random() * Math.PI * 2);
      for (const ni of [si, ti]) {
        let adj = nodeToEdges.get(ni); if (!adj) { adj = []; nodeToEdges.set(ni, adj); }
        adj.push(ei);
      }
    }
  }

  if (removed || newNodes.length > 0) {
    nodeLayer?.setNodes(simNodes.map(n => ({ id: n.id, kind: n.kind, tier: n.tier, magnitude: n.magnitude })));
    // 分帧加载期间不重启模拟——等 rebuildFromStore 一次性构建，避免每批都销毁重建导致卡顿
    culler?.buildGrid(simNodes.map(n => ({ x: n.renderedX ?? n.x, y: n.renderedY ?? n.y })));
    lastCullerBuildFrame = renderFrame;
  }
}

function tickerUpdate(ticker: { deltaTime: number }): void {
  if (!app || !stageContainer) return;

  const standardQuality = renderQuality === "standard";
  const dt = Math.min(ticker.deltaTime / 60, 0.1);
  animTime += dt;
  renderFrame++;

  // Camera lerp
  if (isPanningToTarget) {
    panX += (panTargetX - panX) * PAN_LERP; panY += (panTargetY - panY) * PAN_LERP;
    zoom += (zoomTarget - zoom) * PAN_LERP;
    if (Math.abs(panX - panTargetX) < 0.5 && Math.abs(panY - panTargetY) < 0.5 && Math.abs(zoom - zoomTarget) < 0.005) {
      panX = panTargetX; panY = panTargetY; zoom = zoomTarget; isPanningToTarget = false;
    }
    velocityX = 0; velocityY = 0;
  }
  if (velocityX !== 0 || velocityY !== 0) {
    panX += velocityX * dt; panY += velocityY * dt;
    velocityX *= 0.92; velocityY *= 0.92;
    if (Math.abs(velocityX) < 0.05) velocityX = 0;
    if (Math.abs(velocityY) < 0.05) velocityY = 0;
  }

  // Display mode sync
  if (zoom !== prevZoomForMode) {
    const mode = displayModeFromZoom(zoom);
    if (mode !== useGraphStore.getState().displayMode) useGraphStore.getState().setZoom(zoom);
    prevZoomForMode = zoom;
  }

  const gs = useGraphStore.getState();
  const selectedId = gs.selectedNodeId;
  const highlightedIds = [...new Set([...autoHighlightIds(gs), ...gs.answerFocusNodeIds])];
  const referencedIds = gs.referencedNodeIds;
  const highlightedSet = new Set(highlightedIds);
  const referencedSet = new Set(referencedIds);
  const focusEdgeSet = new Set(gs.answerFocusEdgeIds);
  const hasHighlight = highlightedIds.length > 0;
  const displayMode = gs.displayMode;
  const edgeFilter = gs.edgeTypeFilter;
  const filterActive = edgeFilter.size > 0;
  const presentationContext = buildPresentationContext(gs);

  const scene: SceneState = director!.update(dt, simNodes.length > 0);

  // Lerp positions
  for (const n of simNodes) {
    if (n.renderedX == null) { n.renderedX = n.x; n.renderedY = n.y; }
    n.renderedX! += (n.x! - n.renderedX!) * POSITION_LERP;
    n.renderedY! += (n.y! - n.renderedY!) * POSITION_LERP;
  }

  // ── Determine visible node indices ──
  // Build id → simNode index map (needed for both paths)
  const idToSimIdx = new Map<string, number>();
  for (let i = 0; i < simNodes.length; i++) idToSimIdx.set(simNodes[i].id, i);

  let visibleIdxs: number[];
  const visibleNodeIdSet = new Set<string>(); // for edge isolation check

  if (selectedId) {
    // Selection isolation: ONLY selected + highlighted neighbors, skip viewport culling
    visibleNodeIdSet.add(selectedId);
    for (const hid of highlightedSet) visibleNodeIdSet.add(hid);
    visibleIdxs = [];
    for (const nid of visibleNodeIdSet) {
      const idx = idToSimIdx.get(nid);
      if (idx != null) visibleIdxs.push(idx);
    }
  } else {
    // Normal: viewport culling. The layout only lerps a little between frames,
    // so rebuilding the spatial grid every frame just burns CPU and allocates.
    if (renderFrame - lastCullerBuildFrame >= (standardQuality ? STANDARD_CULLER_REBUILD_INTERVAL : CULLER_REBUILD_INTERVAL)) {
      culler!.buildGrid(simNodes.map(n => ({ x: n.renderedX ?? n.x, y: n.renderedY ?? n.y })));
      lastCullerBuildFrame = renderFrame;
    }
    const canvasW = (app.canvas as HTMLCanvasElement).width / dpr;
    const canvasH = (app.canvas as HTMLCanvasElement).height / dpr;
    const viewportPad = standardQuality ? 0.18 : 0.5;
    const mx = canvasW / zoom * viewportPad, my2 = canvasH / zoom * viewportPad;
    const vx1 = -panX / zoom - mx, vy1 = -panY / zoom - my2;
    const vx2 = (canvasW - panX) / zoom + mx, vy2 = (canvasH - panY) / zoom + my2;
    visibleIdxs = culler!.queryViewport(vx1, vy1, vx2, vy2);
  }
  if (standardQuality && !selectedId && visibleIdxs.length > STANDARD_MAX_VISIBLE_NODES) {
    const stride = Math.ceil(visibleIdxs.length / STANDARD_MAX_VISIBLE_NODES);
    visibleIdxs = visibleIdxs.filter((_, index) => index % stride === 0);
  }

  director!.setDimTarget((hasHighlight && !selectedId) ? 0.2 : 1);

  // Camera transform
  stageContainer.x = panX; stageContainer.y = panY;
  stageContainer.scale.set(zoom);

  // ── Nodes ──
  const nodeData: Array<{
    idx: number; kind: string; x: number; y: number; scale: number; alpha: number;
    isSelected: boolean; isHovered: boolean; isNeighbor: boolean; isReferenced: boolean;
  }> = [];

  for (const ni of visibleIdxs) {
    const n = simNodes[ni]; if (!n) continue;
    const graphNode = storeNodeById.get(n.id) ?? n;
    if (!isNodeVisibleForGraphMode(graphNode, presentationContext)) continue;
    const attention = getNodeAttention(graphNode, presentationContext);
    if (attention <= 0.01) continue;
    const sel = n.id === selectedId;
    const neigh = hasHighlight && !sel && highlightedSet.has(n.id);
    const refd = hasHighlight && !sel && !neigh && referencedSet.has(n.id);
    const closeBreathFactor = standardQuality ? 1 : displayMode === "focus" ? 1.8 : displayMode === "explore" ? 1.35 : 1;
    const breathAmp = standardQuality ? 0 : sel ? 0.045 : n.tier >= 3 ? 0.032 : 0.024;
    const breathWave = Math.sin(animTime * (1.55 + n.tier * 0.22) + n.pulsePhase);
    const breath = 1 + breathAmp * closeBreathFactor * breathWave;
    const closeTwinkle = standardQuality || displayMode === "panorama"
      ? 1
      : 0.93 + 0.07 * Math.sin(animTime * (1.85 + n.tier * 0.31) + n.pulsePhase * 1.37);
    const backgroundAlphaFactor = attention < 0.5
      ? (displayMode === "panorama" ? 0.38 : 0.52)
      : 1;
    const s = n.magnitude * breath * scene.birthScale * (0.82 + attention * 0.20);
    const a = Math.min(scene.emergenceAlpha, scene.birthAlpha, scene.dimAlpha) * scene.unselectAlpha * (0.12 + attention * 0.72) * backgroundAlphaFactor * closeTwinkle;
    nodeData.push({ idx: ni, kind: n.kind, x: n.renderedX!, y: n.renderedY!, scale: s, alpha: a, isSelected: sel, isHovered: false, isNeighbor: neigh, isReferenced: refd });
  }
  nodeLayer!.update(nodeData);

  // ── Edges (use pre-built nodeToEdges adjacency) ──
  const visibleEdgeSet = new Set<number>();
  for (const ni of visibleIdxs) {
    const adj = nodeToEdges.get(ni);
    if (adj) for (const ei of adj) visibleEdgeSet.add(ei);
  }

  const edgeData: Array<{
    id: string; sx: number; sy: number; tx: number; ty: number;
    kind: string; alpha: number; isSelected: boolean; isEmphasis: boolean; phase: number;
  }> = [];

  for (const ei of visibleEdgeSet) {
    const ent = edgeList[ei]; if (!ent) continue;
    const edgeModel = storeEdgeById.get(ent.id);
    if (!edgeModel) continue;
    const selectedIncident = isSelectedIncidentEdge(edgeModel, selectedId);
    if (!selectedIncident && filterActive && !edgeFilter.has(ent.kind)) continue;
    // Display mode visibility check
    if (!selectedIncident && !isEdgeVisibleInMode(ent.kind, displayMode)) continue;
    const edgeAttention = getEdgeAttention(edgeModel, storeNodeById, presentationContext);
    if (edgeAttention <= 0.01 || !isEdgeVisibleForGraphMode(edgeModel, storeNodeById, presentationContext)) continue;

    const sn = simNodes[ent.si], tn = simNodes[ent.ti];
    if (!sn || !tn) continue;
    // Selection isolation: both endpoints must be in the visible set
    if (selectedId && (!visibleNodeIdSet.has(sn.id) || !visibleNodeIdSet.has(tn.id))) continue;

    const sel = selectedIncident || (selectedId != null && (sn.id === selectedId || tn.id === selectedId));
    const edgeFocused = focusEdgeSet.has(ent.id);
    if (standardQuality && edgeData.length >= STANDARD_MAX_VISIBLE_EDGES && !selectedIncident && !edgeFocused) continue;
    const neigh = hasHighlight && !sel && (highlightedSet.has(sn.id) || highlightedSet.has(tn.id));
    const emph = sel || neigh || edgeFocused;
    const ph = edgePhaseMap.get(ent.id) ?? 0;

    const baseAlpha = EDGE_ALPHA[ent.kind] ?? 0.15;
    let alpha = baseAlpha * modeAlphaFactor(ent.kind, displayMode) * (0.35 + edgeAttention * 0.9);
    if (ent.kind === "belongsTo" && zoom < 0.5) alpha *= 0.4;
    if (selectedIncident) alpha = Math.min(baseAlpha * 2.1, 0.88);
    else if (edgeFocused) alpha = Math.min(baseAlpha * 1.55, 0.82);
    else if (sel) alpha = Math.min(baseAlpha * 1.4, 0.75);
    else if (neigh) alpha = Math.min(baseAlpha * 1.1, 0.65);
    else if (hasHighlight) alpha = baseAlpha * 0.15;
    if (scene.emergencePhase < 2) alpha = 0;
    else if (scene.emergencePhase === 2) alpha *= Math.min((animTime - 1.4) / 0.8, 1);
    if (alpha < 0.005) continue;

    edgeData.push({
      id: ent.id,
      sx: sn.renderedX!, sy: sn.renderedY!, tx: tn.renderedX!, ty: tn.renderedY!,
      kind: ent.kind, alpha, isSelected: sel, isEmphasis: emph, phase: ph,
    });
  }

  edgeLayer!.update(edgeData, zoom, animTime, displayMode, renderQuality);

  // Orbit rings
  const ringData: Array<{ x: number; y: number; radius: number; color: string; alpha: number; phase: number }> = [];
  for (const nd of nodeData) {
    if (!nd.isSelected && !nd.isHovered && !nd.isNeighbor) continue;
    if (standardQuality && !nd.isSelected) continue;
    const n = simNodes[nd.idx];
    const r = (nodeRadius(n.kind) / 2) * n.magnitude * nd.scale;
    if (nd.isSelected) {
      ringData.push({ x: nd.x, y: nd.y, radius: r * 1.52, color: NODE_COLORS[n.kind] || DEFAULT_NODE_COLOR, alpha: 0.42, phase: animTime + n.pulsePhase });
      ringData.push({ x: nd.x, y: nd.y, radius: r * 2.05, color: "#FFFFFF", alpha: 0.16, phase: -animTime * 0.7 + n.pulsePhase });
    } else if (nd.isNeighbor) {
      ringData.push({ x: nd.x, y: nd.y, radius: r * 1.62, color: "#C8D0E0", alpha: 0.22, phase: animTime * 0.6 + n.pulsePhase });
    } else if (nd.isHovered) {
      ringData.push({ x: nd.x, y: nd.y, radius: r * 1.52, color: NODE_COLORS[n.kind] || DEFAULT_NODE_COLOR, alpha: 0.20, phase: animTime + n.pulsePhase });
    }
  }
  orbitRings!.update(ringData, zoom);

  // Star flares
  const flareData: Array<{ x: number; y: number; kind: string; tier: number; magnitude: number; alpha: number }> = [];
  for (const nd of standardQuality ? [] : nodeData) {
    const n = simNodes[nd.idx];
    if (displayMode === "panorama" || nd.alpha < 0.05) continue;
    if (!nd.isSelected && n.tier > 2) continue;
    const closeModeFactor = displayMode === "focus" ? 1 : 0.48;
    const rankFactor = n.tier <= 2 ? 1 : n.tier === 3 ? 0.58 : 0.34;
    const shimmer = 0.72 + 0.28 * Math.sin(animTime * (1.5 + n.tier * 0.28) + n.pulsePhase);
    const selectedFactor = nd.isSelected ? 1 : 0.34;
    const alpha = nd.alpha * closeModeFactor * rankFactor * shimmer * selectedFactor;
    if (alpha < 0.025) continue;
    flareData.push({ x: nd.x, y: nd.y, kind: n.kind, tier: n.tier as any, magnitude: n.magnitude, alpha });
  }
  starFlare!.update(flareData, zoom);

  // ── Labels ──
  const labelData: Array<{ x: number; y: number; text: string; color: string; alpha: number; fontSize: number; shadowColor: string }> = [];
  const maxSoftLabels = standardQuality
    ? (displayMode === "focus" ? STANDARD_MAX_FOCUS_LABELS : STANDARD_MAX_EXPLORE_LABELS)
    : (displayMode === "focus" ? MAX_FOCUS_LABELS : MAX_EXPLORE_LABELS);
  let softLabelCount = 0;
  for (const nd of nodeData) {
    const n = simNodes[nd.idx];
    const isPriority = nd.isSelected || nd.isHovered || nd.isNeighbor || nd.isReferenced;
    const showByZoom = displayMode === "focus"
      || (displayMode === "explore" && (zoom > 0.7 || n.tier <= 2))
      || zoom > PANORAMA_LABEL_ZOOM_MIN;
    if (!isPriority && !showByZoom) continue;
    if (!isPriority && softLabelCount++ >= maxSoftLabels) continue;
    if (scene.emergencePhase < 2 && !isPriority) continue;
    const col = nd.isSelected ? "rgba(255,255,255,1)" : nd.isNeighbor ? "rgba(220,226,238,0.88)" : "rgba(190,202,222,0.76)";
    const fs = nd.isSelected ? 11 : nd.isNeighbor ? 10 : 9;
    const sc = nd.isSelected || nd.isNeighbor ? "#E8ECF4" : "";
    const labelAlpha = nd.isSelected ? 1 : nd.isNeighbor ? 0.88 : nd.isReferenced ? 0.72 : displayMode === "focus" ? 0.72 : 0.58;
    labelData.push({
      // World coords — LabelLayer projects to screen internally
      x: nd.x, y: nd.y + nodeRadius(n.kind) / 2 * n.magnitude * nd.scale + (nd.isSelected ? 14 : 10),
      text: n.label, color: col, alpha: labelAlpha * Math.min(scene.emergenceAlpha, scene.birthAlpha, scene.dimAlpha), fontSize: fs, shadowColor: sc,
    });
  }
  labelLayer!.update(labelData, zoom, panX, panY);

  // Bloom post-processing
  bloomEffect!.setMode(displayMode);
}
