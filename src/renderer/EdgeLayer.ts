/**
 * EdgeLayer — GPU edge rendering via PIXI.Graphics (Round 1).
 * Round 2 will upgrade to PIXI.Mesh for single-draw-call performance.
 */
import { Container, Graphics } from "pixi.js";
import {
  EDGE_COLORS, EDGE_LINE_WIDTH,
  shouldRenderEdgeGlow, shouldRenderEdgeFlow, shouldRenderEdgeArrow,
  type DisplayMode,
} from "../lib/color";
import type { RenderQuality } from "../lib/render-quality";

export interface EdgeUpdateData {
  id: string;
  sx: number; sy: number; tx: number; ty: number;
  kind: string;
  alpha: number;
  isSelected: boolean;
  isEmphasis: boolean;
  phase: number;
}

export class EdgeLayer {
  readonly container: Container;
  private gfx: Graphics;

  // Edge bend cache
  private bendCache = new Map<string, { sign: number; variation: number }>();

  constructor() {
    this.container = new Container();
    (this.container as any).eventMode = "none";
    this.gfx = new Graphics();
    (this.gfx as any).eventMode = "none";
    this.container.addChild(this.gfx);
  }

  update(
    edges: EdgeUpdateData[],
    zoom: number,
    animTime: number,
    displayMode: DisplayMode,
    renderQuality: RenderQuality = "enhanced",
  ): void {
    const g = this.gfx;
    g.clear();
    const standardQuality = renderQuality === "standard";

    for (const e of edges) {
      const dx = e.tx - e.sx, dy = e.ty - e.sy;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1) continue;
      const ux = dx / len, uy = dy / len;

      // Bend
      const useCurve = !standardQuality || e.isSelected || e.isEmphasis;
      const bend = useCurve ? this.getBend(e.id, len, zoom) : 0;
      const cx = (e.sx + e.tx) * 0.5 + (-uy) * bend;
      const cy = (e.sy + e.ty) * 0.5 + ux * bend;

      const color = EDGE_COLORS[e.kind] || "#8791A2";
      const baseWidth = EDGE_LINE_WIDTH[e.kind] ?? 1;
      const width = e.isSelected ? baseWidth + 0.65 : baseWidth;

      // Glow pass (focus mode only)
      if (!standardQuality && (e.isEmphasis) && shouldRenderEdgeGlow(displayMode)) {
        const pulse = 0.78 + Math.sin(animTime * 1.8 + e.phase) * 0.22;
        g.moveTo(e.sx, e.sy);
        g.quadraticCurveTo(cx, cy, e.tx, e.ty);
        g.stroke({
          color: hexToNumber(color),
          alpha: Math.min(e.alpha * 0.18 * pulse, e.isSelected ? 0.22 : 0.10),
          width: Math.max(width * (e.isSelected ? 5.5 : 3.5), 2.5 / zoom),
        });
      }

      // Main rail
      g.moveTo(e.sx, e.sy);
      if (useCurve) g.quadraticCurveTo(cx, cy, e.tx, e.ty);
      else g.lineTo(e.tx, e.ty);
      g.stroke({
        color: hexToNumber(color),
        alpha: e.alpha * 0.78,
        width,
      });

      // Highlight for selected/hovered
      if (e.isEmphasis) {
        g.moveTo(e.sx, e.sy);
        if (useCurve) g.quadraticCurveTo(cx, cy, e.tx, e.ty);
        else g.lineTo(e.tx, e.ty);
        g.stroke({
          color: hexToNumber(color),
          alpha: Math.min(e.alpha * 1.2, 1),
          width: width + (e.isSelected ? 1.6 : 0.9),
        });
      }

      // Flow particles (simplified — Round 2 GPU upgrade)
      if (!standardQuality && e.alpha > 0.035 && e.isEmphasis && shouldRenderEdgeFlow(displayMode)) {
        const particleCount = e.isSelected ? 4 : 2;
        for (let pi = 0; pi < particleCount; pi++) {
          const t = (animTime * 0.45 + e.phase + pi / particleCount) % 1;
          const p = pointOnQuad(e.sx, e.sy, cx, cy, e.tx, e.ty, t);
          const r = (e.isSelected ? 2.25 : 1.35) / zoom;
          g.circle(p.x, p.y, r);
          g.fill({ color: hexToNumber(color), alpha: e.isSelected ? 0.87 : 0.2 });
        }
      }

      // Arrow
      const shouldDrawArrow = standardQuality
        ? e.isSelected
        : e.isEmphasis || zoom > 0.45;
      if (shouldDrawArrow && shouldRenderEdgeArrow(displayMode)) {
        const tgtR = 10; // approximate
        const endT = Math.max(0, 1 - (tgtR + 3) / len);
        const endP = pointOnQuad(e.sx, e.sy, cx, cy, e.tx, e.ty, endT);
        const tan = tangentOnQuad(e.sx, e.sy, cx, cy, e.tx, e.ty, endT);
        const angle = Math.atan2(tan.y, tan.x);
        const arrowSize = e.isSelected ? 7 : 4;
        g.moveTo(endP.x, endP.y);
        g.lineTo(
          endP.x - arrowSize * Math.cos(angle - 0.6),
          endP.y - arrowSize * Math.sin(angle - 0.6),
        );
        g.lineTo(
          endP.x - arrowSize * Math.cos(angle + 0.6),
          endP.y - arrowSize * Math.sin(angle + 0.6),
        );
        g.closePath();
        g.fill({ color: hexToNumber(color), alpha: Math.min(e.alpha * 1.3, 1) });
      }
    }
  }

  private getBend(id: string, len: number, zoom: number): number {
    let cached = this.bendCache.get(id);
    if (!cached) {
      let hash = 0;
      for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
      cached = { sign: hash % 2 === 0 ? 1 : -1, variation: 0.72 + (Math.abs(hash) % 41) / 100 };
      this.bendCache.set(id, cached);
    }
    const zoomDamp = Math.max(0.5, Math.min(1, zoom));
    const curveMin = 12, curveMax = 96;
    return cached.sign * Math.min(curveMax / zoomDamp, Math.max(curveMin / zoomDamp, len * 0.09 * cached.variation));
  }

  destroy(): void {
    this.gfx.destroy();
    this.container.destroy({ children: true });
  }
}

// ── Math helpers ──

function pointOnQuad(sx: number, sy: number, cx: number, cy: number, tx: number, ty: number, t: number): { x: number; y: number } {
  const mt = 1 - t;
  return {
    x: mt * mt * sx + 2 * mt * t * cx + t * t * tx,
    y: mt * mt * sy + 2 * mt * t * cy + t * t * ty,
  };
}

function tangentOnQuad(sx: number, sy: number, cx: number, cy: number, tx: number, ty: number, t: number): { x: number; y: number } {
  return {
    x: 2 * (1 - t) * (cx - sx) + 2 * t * (tx - cx),
    y: 2 * (1 - t) * (cy - sy) + 2 * t * (ty - cy),
  };
}

function hexToNumber(hex: string): number {
  return parseInt(hex.replace("#", ""), 16);
}
