/**
 * OrbitRing — rotating dashed elliptical ring for selected/hovered/neighbor nodes.
 * Ported from drawOrbitRing() in GraphCanvas.tsx.
 */
import { Graphics } from "pixi.js";

export interface RingConfig {
  x: number; y: number;
  radius: number;
  color: string;
  alpha: number;
  phase: number;
  scaleX?: number;
  scaleY?: number;
}

export class OrbitRings {
  readonly graphics: Graphics;

  constructor() {
    this.graphics = new Graphics();
  }

  update(rings: RingConfig[], zoom: number): void {
    const g = this.graphics;
    g.clear();

    for (const ring of rings) {
      const sx = ring.scaleX ?? 1.22;
      const sy = ring.scaleY ?? 0.72;
      const colorNum = parseInt(ring.color.replace("#", ""), 16);

      // Draw as a series of short arcs (dashed)
      const segments = 48;
      const dashRatio = 0.7; // 70% dash, 30% gap
      const r = ring.radius;

      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2 + ring.phase * 0.18;
        const a1 = ((i + dashRatio) / segments) * Math.PI * 2 + ring.phase * 0.18;

        const x0 = Math.cos(a0) * r * sx;
        const y0 = Math.sin(a0) * r * sy;
        const x1 = Math.cos(a1) * r * sx;
        const y1 = Math.sin(a1) * r * sy;

        g.moveTo(ring.x + x0, ring.y + y0);
        g.lineTo(ring.x + x1, ring.y + y1);
        g.stroke({
          color: colorNum,
          alpha: ring.alpha,
          width: 0.9 / Math.max(zoom, 0.8),
        });
      }
    }
  }
}
