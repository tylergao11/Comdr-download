/**
 * StarTextureAtlas — generates pre-rendered star glow textures as PIXI.Texture.
 * Ported from buildStarTemplates() in GraphCanvas.tsx.
 *
 * Each texture is a layered composition:
 *   1. Outer glow (radial gradient, "lighter" blend)
 *   2. Tilted corona (elliptical glow)
 *   3. Radial spokes (4-8 per star)
 *   4. Inner glow (white core → colored)
 *   5. Core gradient (bright offset center)
 *   6. Edge ring (white semi-transparent)
 *   7. Highlight dot (small white speck)
 */
import { Texture } from "pixi.js";
import {
  NODE_COLORS, NODE_SIZES, DEFAULT_NODE_SIZE,
  STAR_SPOKE_COUNTS, STAR_SPOKE_LENGTH, STAR_SPOKE_LINE_WIDTH,
} from "../lib/color";

const STAR_TEMPLATE_SCALE = 4.8;
const RENDER_DPR_MAX = 1.75;

function alphaToHex(a: number): string {
  const v = Math.round(Math.max(0, Math.min(1, a)) * 255);
  return v.toString(16).padStart(2, "0");
}

/** Build all star textures and return a Map<kind, PIXI.Texture>. */
export function buildStarTextures(): Map<string, Texture> {
  const textures = new Map<string, Texture>();
  const dpr = Math.min(window.devicePixelRatio || 1, RENDER_DPR_MAX);

  for (const [kind, color] of Object.entries(NODE_COLORS)) {
    const size = NODE_SIZES[kind] || DEFAULT_NODE_SIZE;
    const r = size / 2;
    const tplSize = Math.ceil(r * STAR_TEMPLATE_SCALE);
    const canvas = document.createElement("canvas");
    canvas.width = tplSize * 2 * dpr;
    canvas.height = tplSize * 2 * dpr;
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = tplSize, cy = tplSize;

    ctx.globalCompositeOperation = "lighter";

    // 1. Outer glow
    const outerGrad = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 4.1);
    outerGrad.addColorStop(0, color + "30");
    outerGrad.addColorStop(0.18, color + "18");
    outerGrad.addColorStop(0.52, color + "08");
    outerGrad.addColorStop(1, "transparent");
    ctx.fillStyle = outerGrad;
    ctx.beginPath(); ctx.arc(cx, cy, r * 4.1, 0, Math.PI * 2); ctx.fill();

    // 2. Tilted corona
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((kind.length * 17) * Math.PI / 180);
    ctx.scale(1.65, 0.42);
    const corona = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.35);
    corona.addColorStop(0, color + "16");
    corona.addColorStop(0.46, color + "09");
    corona.addColorStop(1, "transparent");
    ctx.fillStyle = corona;
    ctx.beginPath(); ctx.arc(0, 0, r * 2.35, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // 3. Radial spokes
    const spokeCount = STAR_SPOKE_COUNTS[kind] || (kind === "node" ? 4 : 0);
    if (spokeCount > 0) {
      const spokeLen = r * (STAR_SPOKE_LENGTH[kind] || 1.55);
      const spokeLw = STAR_SPOKE_LINE_WIDTH[kind] || 0.55;
      for (let s = 0; s < spokeCount; s++) {
        const angle = (Math.PI * 2 / spokeCount) * s + (kind === "node" ? Math.PI / 4 : 0);
        drawSpoke(ctx, cx, cy, angle, spokeLen, color, spokeLw, 0.28);
      }
      // Extra faint white diagonal spokes for document/script
      if (kind === "document" || kind === "script") {
        for (const angle of [Math.PI / 4, -Math.PI / 4]) {
          drawSpoke(ctx, cx, cy, angle, spokeLen * 0.58, "#FFFFFF", spokeLw * 0.45, 0.20);
        }
      }
    }

    // 4. Inner glow
    const innerGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 1.3);
    innerGrad.addColorStop(0, "#FFFFFF");
    innerGrad.addColorStop(0.12, "#FFFFFFd9");
    innerGrad.addColorStop(0.34, color + "a8");
    innerGrad.addColorStop(0.72, color + "32");
    innerGrad.addColorStop(1, "transparent");
    ctx.fillStyle = innerGrad;
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.3, 0, Math.PI * 2); ctx.fill();

    // 5. Core
    const coreGrad = ctx.createRadialGradient(cx - r * 0.12, cy - r * 0.16, 0, cx, cy, r * 0.58);
    coreGrad.addColorStop(0, "rgba(255,255,255,1)");
    coreGrad.addColorStop(0.22, "rgba(255,255,255,0.94)");
    coreGrad.addColorStop(0.48, color + "e6");
    coreGrad.addColorStop(1, color + "00");
    ctx.fillStyle = coreGrad;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2); ctx.fill();

    // 6. Edge ring
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(255,255,255,0.36)";
    ctx.lineWidth = Math.max(0.7, r * 0.045);
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.44, 0, Math.PI * 2); ctx.stroke();

    // 7. Highlight dot
    ctx.fillStyle = "rgba(255,255,255,0.84)";
    ctx.beginPath();
    ctx.arc(cx - r * 0.16, cy - r * 0.18, Math.max(0.9, r * 0.12), 0, Math.PI * 2);
    ctx.fill();

    // Convert to PIXI.Texture
    const texture = Texture.from(canvas);
    textures.set(kind, texture);
  }

  return textures;
}

function drawSpoke(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  angle: number, length: number,
  color: string, width: number, alpha: number,
): void {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const grad = ctx.createLinearGradient(
    cx - length * cos, cy - length * sin,
    cx + length * cos, cy + length * sin,
  );
  grad.addColorStop(0, "transparent");
  grad.addColorStop(0.36, color + alphaToHex(alpha * 0.42));
  grad.addColorStop(0.5, color + alphaToHex(alpha));
  grad.addColorStop(0.64, color + alphaToHex(alpha * 0.42));
  grad.addColorStop(1, "transparent");
  ctx.save();
  ctx.strokeStyle = grad;
  ctx.lineWidth = width;
  ctx.shadowColor = color;
  ctx.shadowBlur = length * 0.08;
  ctx.beginPath();
  ctx.moveTo(cx - length * cos, cy - length * sin);
  ctx.lineTo(cx + length * cos, cy + length * sin);
  ctx.stroke();
  ctx.restore();
}
