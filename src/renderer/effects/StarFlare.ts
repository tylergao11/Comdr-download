/**
 * StarFlare — cross-shaped light rays emanating from selected nodes.
 * Ported from drawFlare() in GraphCanvas.tsx.
 */
import { Graphics } from "pixi.js";
import {
  FLARE_LENGTH_RATIO, FLARE_ALPHA,
  NODE_SIZES, DEFAULT_NODE_SIZE,
  NODE_COLORS, DEFAULT_NODE_COLOR,
  type NodeTier,
} from "../../lib/color";

export interface FlareConfig {
  x: number; y: number;
  kind: string;
  tier: number;
  magnitude: number;
  alpha: number;
}

export class StarFlare {
  readonly graphics: Graphics;

  constructor() {
    this.graphics = new Graphics();
  }

  update(flares: FlareConfig[], zoom: number): void {
    const g = this.graphics;
    g.clear();

    for (const f of flares) {
      const color = NODE_COLORS[f.kind] || DEFAULT_NODE_COLOR;
      const baseSize = NODE_SIZES[f.kind] || DEFAULT_NODE_SIZE;
      const r = (baseSize / 2) * f.magnitude;
      const t = f.tier as NodeTier;
      const flareLen = r * (FLARE_LENGTH_RATIO[t] || 3.0) / f.magnitude;
      const flareAlpha = (FLARE_ALPHA[t] || 0.35) * f.alpha;
      const colorNum = parseInt(color.replace("#", ""), 16);

      // Primary axes (vertical + horizontal)
      this.drawFlareRay(g, f.x, f.y, 0, flareLen, colorNum, flareAlpha, 1.2 / zoom);
      this.drawFlareRay(g, f.x, f.y, Math.PI / 2, flareLen, colorNum, flareAlpha, 1.2 / zoom);
      // Secondary diagonals (shorter, fainter)
      this.drawFlareRay(g, f.x, f.y, Math.PI / 4, flareLen * 0.5, colorNum, flareAlpha * 0.5, 0.6 / zoom);
      this.drawFlareRay(g, f.x, f.y, -Math.PI / 4, flareLen * 0.5, colorNum, flareAlpha * 0.5, 0.6 / zoom);
    }
  }

  private drawFlareRay(g: Graphics, cx: number, cy: number, angle: number, length: number, color: number, alpha: number, width: number): void {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    // Gradient approximated with two strokes: a bright center and fainter edges
    // Center bright line
    const hLen = length * 0.5;
    g.moveTo(cx - hLen * cos, cy - hLen * sin);
    g.lineTo(cx + hLen * cos, cy + hLen * sin);
    g.stroke({ color, alpha: alpha * 1.8, width: width * 0.4 });

    // Outer fade
    g.moveTo(cx - length * cos, cy - length * sin);
    g.lineTo(cx + length * cos, cy + length * sin);
    g.stroke({ color, alpha: alpha, width });
  }
}
