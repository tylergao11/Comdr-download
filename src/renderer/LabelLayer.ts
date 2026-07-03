/**
 * LabelLayer — Canvas 2D overlay for text labels.
 * WebGL text rendering is expensive and low-quality — keep labels on Canvas 2D.
 *
 * Receives world-space coordinates and projects them to screen space
 * using the current camera (pan + zoom).
 */
import { getRenderQuality } from "../lib/render-quality";

export interface LabelData {
  x: number; y: number;  // world-space position
  text: string;
  color: string;
  alpha: number;
  fontSize: number;
  shadowColor: string;
}

export class LabelLayer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private container: HTMLElement;
  private standardQuality: boolean;

  constructor(container: HTMLElement) {
    this.container = container;
    this.standardQuality = getRenderQuality() === "standard";
    this.canvas = document.createElement("canvas");
    this.canvas.style.cssText =
      "position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:1;";
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d")!;
  }

  /** @param labels world-space label data
   *  @param zoom current camera zoom
   *  @param panX current camera pan X
   *  @param panY current camera pan Y */
  update(labels: LabelData[], zoom: number, panX: number, panY: number): void {
    const rect = this.container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, this.standardQuality ? 1 : 1.75);
    const w = rect.width || 800, h = rect.height || 600;

    if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) {
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    for (const l of labels) {
      // Project world → screen
      const sx = l.x * zoom + panX;
      const sy = l.y * zoom + panY;
      const screenFontSize = Math.max(9, Math.min(16, l.fontSize * zoom * 0.9));

      ctx.globalAlpha = l.alpha;
      ctx.font = `${screenFontSize}px 'JetBrains Mono', monospace`;
      if (!this.standardQuality && l.shadowColor) {
        ctx.shadowColor = l.shadowColor;
        ctx.shadowBlur = Math.min(8, 4 * zoom);
      }
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, sx, sy);
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
  }

  destroy(): void {
    if (this.canvas && this.container.contains(this.canvas)) {
      this.container.removeChild(this.canvas);
    }
  }
}
