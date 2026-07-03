/**
 * Shared constants — single source of truth for Canvas rendering.
 * Must stay in sync with theme.css tokens.
 *
 * Palette: 深空银白星场 — type is expressed by magnitude, not saturated hue.
 */

export function alphaToHex(a: number): string {
  const v = Math.round(Math.max(0, Math.min(1, a)) * 255);
  return v.toString(16).padStart(2, "0");
}

// ── Core palette (matches theme.css, used as documentation anchors) ──
// These are intentionally not exported — Canvas code uses NODE_COLORS/EDGE_COLORS below.
// When changing theme.css accent tokens, update NODE_COLORS and EDGE_COLORS below.

/** Muted text label color with caller-controlled alpha. */
export function textLabelColor(alpha: number): string {
  return `rgba(210,218,232,${alpha})`;
}

// ── Node tiers ──
export type NodeTier = 1 | 2 | 3 | 4;
export const KIND_TIER: Record<string, NodeTier> = {
  document: 1, script: 2, node: 3, component: 3, asset: 3, method: 4,
};

// Tier-based breathing parameters (period ms, amplitude 0-1)
export const TIER_BREATH: Record<NodeTier, { period: number; amplitude: number; hold: boolean }> = {
  1: { period: 5600, amplitude: 0.025, hold: true },  // document: polaris slow
  2: { period: 3600, amplitude: 0.045, hold: false }, // script: planetary
  3: { period: 2200, amplitude: 0.06,  hold: false }, // node: stellar
  4: { period: 900,  amplitude: 0.08,  hold: false }, // method/asset: twinkle
};

// Tier magnitude range [min, max] — within-tier adjustment by connection count
export const TIER_MAG_RANGE: Record<NodeTier, [number, number]> = {
  1: [1.0, 1.25],
  2: [1.0, 1.2],
  3: [0.85, 1.1],
  4: [0.65, 0.95],
};

// ── Node colors (brand starfield: silver-white with subtle temperature shifts) ──
export const NODE_COLORS: Record<string, string> = {
  document:  "#F2F5FA",
  script:    "#B9B7FF",
  node:      "#CDD6E6",
  component: "#8EA5C7",
  method:    "#8F8DD6",
  asset:     "#8FD3C7",
};
export const DEFAULT_NODE_COLOR = "#C8D0E0";

// Node base diameters
export const NODE_SIZES: Record<string, number> = {
  document: 52, script: 38, node: 28, component: 26, method: 18, asset: 16,
};
export const DEFAULT_NODE_SIZE = 26;

// Star spoke parameters (only document and script have radial spokes)
export const STAR_SPOKE_COUNTS: Record<string, number> = { document: 8, script: 6 };
export const STAR_SPOKE_LENGTH: Record<string, number> = { document: 2.2, script: 1.8 };
export const STAR_SPOKE_LINE_WIDTH: Record<string, number> = { document: 1.0, script: 0.8 };

// Per-tier flare length ratio and alpha
export const FLARE_LENGTH_RATIO: Record<NodeTier, number> = { 1: 3.5, 2: 3.0, 3: 2.5, 4: 2.0 };
export const FLARE_ALPHA: Record<NodeTier, number> = { 1: 0.40, 2: 0.35, 3: 0.30, 4: 0.25 };

// Breath boost for selected nodes vs normal
export const BREATH_SELECT_BOOST: Record<NodeTier, number> = { 1: 2.0, 2: 1.6, 3: 1.4, 4: 1.2 };
export const BREATH_NORMAL_FACTOR = 0.6; // non-selected nodes breathe at 60%

// ── Edge colors and visual tiers ──
export const EDGE_COLORS: Record<string, string> = {
  calls: "#B9B7FF",
  triggers: "#E8ECF4",
  hasComp: "#BFC8D8",
  typeOf: "#A9B4FF",
  belongsTo: "#687386",
  refs: "#8FD3C7",
  imports: "#7E899B",
};

export const EDGE_ALPHA: Record<string, number> = {
  calls: 0.24, triggers: 0.28,
  hasComp: 0.18, typeOf: 0.18,
  belongsTo: 0.07, refs: 0.13, imports: 0.12,
};

export const EDGE_LINE_WIDTH: Record<string, number> = {
  calls: 1.8, triggers: 1.5,
  hasComp: 1.2, typeOf: 1.0,
  belongsTo: 0.8, refs: 0.8, imports: 0.8,
};

// ── Edge tier — 亲疏分层 (0=血缘, 1=绑定, 2=引用) ──
export const EDGE_TIER: Record<string, number> = {
  belongsTo: 0, hasComp: 0,    // 血缘级
  typeOf: 1, calls: 1, triggers: 1,  // 绑定级
  refs: 2, imports: 2,         // 引用级
};

// ── Display mode — 缩放联动自动切换 ──
export type DisplayMode = 'panorama' | 'explore' | 'focus';
export const ZOOM_PANORAMA_MAX = 0.5;   // < 0.5 → panorama（仅血缘边）
export const ZOOM_EXPLORE_MAX = 1.2;    // 0.5-1.2 → explore（血缘+绑定）；> 1.2 → focus（全部边）

/** 根据 zoom 推导 display mode */
export function displayModeFromZoom(z: number): DisplayMode {
  if (z < ZOOM_PANORAMA_MAX) return 'panorama';
  if (z <= ZOOM_EXPLORE_MAX) return 'explore';
  return 'focus';
}

// ── Per-mode edge visibility ──
// panorama: only tier 0 edges (belongsTo + hasComp), heavily attenuated
// explore: all edges, alpha scaled by tier proximity
// focus: all edges, full alpha, selection-driven highlighting

/** 边类型在指定模式下是否可见（不依赖选中/过滤状态，仅模式决定） */
export function isEdgeVisibleInMode(kind: string, mode: DisplayMode): boolean {
  const tier = EDGE_TIER[kind] ?? 2;
  if (mode === 'panorama') return tier === 0;          // 仅血缘（超远视角）
  return true;                                          // explore / focus: 全部显示，alpha 靠 modeAlphaFactor 分级
}

/** 亲密度分数 0-1（仅基于边类型层级，不包含 BFS 距离——BFS 距离在选中节点时计算） */
export function tierProximity(kind: string): number {
  const tier = EDGE_TIER[kind] ?? 2;
  return 1 - tier / 3; // tier 0 → 1.0, tier 1 → 0.67, tier 2 → 0.33
}

/** 按 display mode 计算边的 alpha 缩放因子 */
export function modeAlphaFactor(kind: string, mode: DisplayMode): number {
  if (mode === 'panorama') return 0.35; // 全景模式下所有边统一大幅衰减
  if (mode === 'explore') return 0.45 + tierProximity(kind) * 0.55; // 探索模式按亲密度分级
  return 1.0; // 聚焦模式全量
}

export const EDGE_FLOW_SPEED: Record<string, number> = { calls: 0.6, triggers: 0.9 };
export const EDGE_FLOW_ALPHA: Record<string, string> = { calls: "33", triggers: "44" };

export const EDGE_HOVER_BOOST = 2.0;
export const EDGE_SELECT_BOOST = 2.5;

// ── Display mode → animation gating ──
// Far away (panorama): many nodes visible, freeze expensive animations
// Close up (focus): few nodes, full detail
export function shouldRenderEdgeGlow(mode: DisplayMode): boolean { return mode === 'focus'; }
export function shouldRenderEdgeFlow(mode: DisplayMode): boolean { return mode !== 'panorama'; }
export function shouldRenderEdgeArrow(mode: DisplayMode): boolean { return mode !== 'panorama'; }
export function shouldRenderNodeFlare(mode: DisplayMode): boolean { return mode === 'focus'; }

// ── Operation type → icon + color (for EventTimeline) ──
export interface OpVisual {
  icon: string;
  color: string;
  label: string;
}

export const OP_VISUALS: Record<string, OpVisual> = {
  "round-start":        { icon: "◈", color: "#C8D0E0", label: "轮次" },
  "command-executed":   { icon: "▸", color: "#D7DDE8", label: "命令" },
  "hypergraph-sync":    { icon: "⋔", color: "#BFC8D8", label: "同步" },
  "session-start":      { icon: "✦", color: "#E8ECF4", label: "会话" },
  "session-done":       { icon: "✓", color: "#C8D0E0", label: "完成" },
  "session-error":      { icon: "✗", color: "#F87171", label: "失败" },
  "error":              { icon: "⊗", color: "#F87171", label: "错误" },
};

export function getOpVisual(kind: string): OpVisual {
  return OP_VISUALS[kind] || { icon: "·", color: "#585870", label: kind };
}

/**
 * 全局硬隐藏节点类型。
 * 具体模式下的显示/隐藏由 graph-presentation 决定；这里仅保留不可恢复的硬屏蔽入口。
 */
export const HIDDEN_NODE_KINDS: ReadonlySet<string> = new Set([]);
