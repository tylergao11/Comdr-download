/**
 * InteractionManager — handles zoom/pan/hit testing/context menu on the WebGL canvas.
 */
export interface InteractionCallbacks {
  onPan: (dx: number, dy: number) => void;
  onZoom: (factor: number, ox: number, oy: number) => void;
  onDragVelocity: (vx: number, vy: number) => void;
  getHoveredId: (mx: number, my: number) => string | null;
  onClick: (nodeId: string | null) => void;
  getNodeAt: (mx: number, my: number) => { id: string; label: string; path: string; kind: string } | null;
}

export class InteractionManager {
  private canvas: HTMLCanvasElement;
  private cb: InteractionCallbacks;
  private isDragging = false;
  private dragDistance = 0;
  private lastX = 0;
  private lastY = 0;
  private prevMX = 0;
  private prevMY = 0;
  private hoveredId: string | null = null;
  private onMouseUp: (() => void) | null = null;
  private onMouseMove: ((e: MouseEvent) => void) | null = null;
  private ctxMenuEl: HTMLDivElement | null = null;

  private static DRAG_THRESHOLD = 10;

  constructor(canvas: HTMLCanvasElement, cb: InteractionCallbacks) {
    this.canvas = canvas;
    this.cb = cb;
    this.setup();
  }

  private setup(): void {
    const { canvas } = this;

    canvas.addEventListener("wheel", (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      this.cb.onZoom(factor, e.offsetX, e.offsetY);
    }, { passive: false });

    canvas.addEventListener("mousedown", (e: MouseEvent) => {
      this.isDragging = true;
      this.dragDistance = 0;
      this.lastX = e.offsetX; this.lastY = e.offsetY;
      this.prevMX = e.offsetX; this.prevMY = e.offsetY;
      this.cb.onDragVelocity(0, 0);
    });

    this.onMouseUp = () => {
      this.isDragging = false;
    };
    window.addEventListener("mouseup", this.onMouseUp);

    this.onMouseMove = (e: MouseEvent) => {
      if (!this.isDragging) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      const dx = mx - this.lastX, dy = my - this.lastY;
      this.dragDistance += Math.abs(dx) + Math.abs(dy);
      this.cb.onDragVelocity(mx - this.prevMX, my - this.prevMY);
      this.prevMX = mx; this.prevMY = my;
      this.cb.onPan(dx, dy);
      this.lastX = mx; this.lastY = my;
    };
    window.addEventListener("mousemove", this.onMouseMove);

    canvas.addEventListener("mousemove", (e: MouseEvent) => {
      if (this.isDragging) return;
      const hit = this.cb.getHoveredId(e.offsetX, e.offsetY);
      if (hit !== this.hoveredId) {
        this.hoveredId = hit;
        canvas.style.cursor = hit ? "pointer" : "grab";
      }
    });

    canvas.addEventListener("mouseleave", () => {
      this.hoveredId = null;
      canvas.style.cursor = "grab";
    });

    canvas.addEventListener("click", (e: MouseEvent) => {
      if (this.dragDistance > InteractionManager.DRAG_THRESHOLD) return;
      const hit = this.cb.getHoveredId(e.offsetX, e.offsetY);
      this.cb.onClick(hit);
    });

    canvas.addEventListener("contextmenu", (e: MouseEvent) => {
      e.preventDefault();
      if (this.dragDistance > InteractionManager.DRAG_THRESHOLD) return;
      const node = this.cb.getNodeAt(e.offsetX, e.offsetY);
      if (!node) return;
      const rect = canvas.getBoundingClientRect();
      this.showContextMenu(e.clientX - rect.left, e.clientY - rect.top, node);
    });
  }

  private showContextMenu(mx: number, my: number, node: { id: string; label: string; path: string; kind: string }): void {
    this.hideContextMenu();
    const menu = document.createElement("div");
    menu.style.cssText = `
      position:absolute; left:${mx}px; top:${my}px;
      background:rgba(15,15,30,0.95); border:1px solid rgba(255,255,255,0.12);
      border-radius:8px; padding:4px; z-index:1000;
      font-family:'JetBrains Mono',monospace; font-size:12px;
      color:#ccc; min-width:140px;
      backdrop-filter: blur(12px);
    `;

    const items = [
      { label: "Focus", action: () => { /* signal to panToNode */ } },
      { label: "Copy Path", action: () => { navigator.clipboard.writeText(node.path); } },
      { label: "Copy ID", action: () => { navigator.clipboard.writeText(node.id); } },
    ];

    for (const item of items) {
      const el = document.createElement("div");
      el.textContent = item.label;
      el.style.cssText = "padding:6px 12px; cursor:pointer; border-radius:4px;";
      el.onmouseenter = () => { el.style.background = "rgba(255,255,255,0.08)"; };
      el.onmouseleave = () => { el.style.background = "transparent"; };
      el.onclick = () => { item.action(); this.hideContextMenu(); };
      menu.appendChild(el);
    }

    document.body.appendChild(menu);
    this.ctxMenuEl = menu;
    setTimeout(() => document.addEventListener("click", () => this.hideContextMenu(), { once: true }), 0);
  }

  private hideContextMenu(): void {
    if (this.ctxMenuEl) { this.ctxMenuEl.remove(); this.ctxMenuEl = null; }
  }

  destroy(): void {
    if (this.onMouseUp) window.removeEventListener("mouseup", this.onMouseUp);
    if (this.onMouseMove) window.removeEventListener("mousemove", this.onMouseMove);
    this.hideContextMenu();
  }
}
