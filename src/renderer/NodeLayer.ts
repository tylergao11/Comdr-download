/**
 * NodeLayer — node rendering via PIXI.Container.
 * Start with regular Container for reliability; will upgrade to ParticleContainer
 * once the v8 rendering pipeline quirks are resolved.
 */
import { Container, Sprite } from "pixi.js";
import { NODE_COLORS, NODE_SIZES, DEFAULT_NODE_SIZE } from "../lib/color";

const STAR_VISUAL_FACTOR = 3.35;

export interface NodeSpriteData {
  id: string;
  kind: string;
  tier: number;
  magnitude: number;
}

export interface NodeUpdateData {
  idx: number;
  kind: string;
  x: number; y: number;
  scale: number;
  alpha: number;
  isSelected: boolean;
  isHovered: boolean;
  isNeighbor: boolean;
  isReferenced: boolean;
}

export class NodeLayer {
  readonly container: Container;
  private sprites: Sprite[] = [];
  private textures = new Map<string, any>();
  private baseSizes: Float32Array = new Float32Array(0);

  constructor(_maxNodes: number) {
    this.container = new Container();
    (this.container as any).eventMode = "none";
  }

  setTexture(kind: string, texture: any): void {
    this.textures.set(kind, texture);
  }

  setNodes(nodes: NodeSpriteData[]): void {
    // Trim excess sprites
    while (this.sprites.length > nodes.length) {
      const s = this.sprites.pop()!;
      this.container.removeChild(s);
      s.destroy();
    }
    // Add new sprites
    while (this.sprites.length < nodes.length) {
      const tex = this.textures.get("document") ?? null;
      const sprite = new Sprite(tex);
      sprite.anchor.set(0.5);
      sprite.visible = false;
      (sprite as any).eventMode = "none";
      this.sprites.push(sprite);
      this.container.addChild(sprite);
    }
    // Assign textures by kind
    for (let i = 0; i < nodes.length; i++) {
      const tex = this.textures.get(nodes[i].kind);
      if (tex) this.sprites[i].texture = tex;
    }
    // Pre-compute base sizes
    this.baseSizes = new Float32Array(nodes.length);
    for (let i = 0; i < nodes.length; i++) {
      this.baseSizes[i] = (NODE_SIZES as Record<string, number>)[nodes[i].kind] || DEFAULT_NODE_SIZE;
    }
  }

  update(data: NodeUpdateData[]): void {
    for (const s of this.sprites) s.visible = false;

    for (const d of data) {
      const sprite = this.sprites[d.idx];
      if (!sprite) continue;

      sprite.visible = true;
      sprite.x = d.x;
      sprite.y = d.y;

      const baseSize = this.baseSizes[d.idx] || DEFAULT_NODE_SIZE;
      const texW = sprite.texture.width || 64;
      const desiredWorldDiam = baseSize * STAR_VISUAL_FACTOR * d.scale;
      const spriteScale = texW > 0 ? desiredWorldDiam / texW : 0.05;
      sprite.scale.set(spriteScale);
      sprite.alpha = d.alpha;

      const color = NODE_COLORS[d.kind] || "#FFFFFF";
      if (d.isSelected) sprite.tint = 0xFFFFFF;
      else if (d.isNeighbor) sprite.tint = parseInt(color.slice(1), 16);
      else sprite.tint = parseInt(color.slice(1), 16);
    }
  }

  destroy(): void {
    for (const s of this.sprites) s.destroy();
    this.sprites = [];
    this.container.destroy({ children: true });
  }
}
