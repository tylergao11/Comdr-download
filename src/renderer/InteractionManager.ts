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
  private activePointerId: number | null = null;
  private activePointers = new Map<number, { mx: number; my: number }>();
  private isPinching = false;
  private pinchDistance = 0;
  private pinchCenterX = 0;
  private pinchCenterY = 0;
  private suppressClick = false;
  private hoveredId: string | null = null;
  private onPointerUp: ((e: PointerEvent) => void) | null = null;
  private onPointerMove: ((e: PointerEvent) => void) | null = null;
  private onPointerCancel: ((e: PointerEvent) => void) | null = null;
  private ctxMenuEl: HTMLDivElement | null = null;

  private static DRAG_THRESHOLD = 10;

  constructor(canvas: HTMLCanvasElement, cb: InteractionCallbacks) {
    this.canvas = canvas;
    this.cb = cb;
    this.setup();
  }

  private setup(): void {
    const { canvas } = this;
    canvas.style.touchAction = "none";

    canvas.addEventListener("wheel", (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      this.cb.onZoom(factor, e.offsetX, e.offsetY);
    }, { passive: false });

    canvas.addEventListener("pointerdown", (e: PointerEvent) => {
      e.preventDefault();
      const { mx, my } = this.canvasPoint(e);
      this.activePointers.set(e.pointerId, { mx, my });
      canvas.setPointerCapture?.(e.pointerId);
      if (this.activePointers.size === 1) {
        this.activePointerId = e.pointerId;
        this.isDragging = true;
        this.isPinching = false;
        this.suppressClick = false;
        this.dragDistance = 0;
        this.lastX = mx; this.lastY = my;
        this.prevMX = mx; this.prevMY = my;
        this.cb.onDragVelocity(0, 0);
        return;
      }
      if (this.activePointers.size === 2) {
        this.beginPinch();
      }
    }, { passive: false });

    this.onPointerUp = (e: PointerEvent) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const { mx, my } = this.canvasPoint(e);
      const canClick = !this.isPinching
        && !this.suppressClick
        && this.activePointerId === e.pointerId
        && this.dragDistance <= InteractionManager.DRAG_THRESHOLD;
      if (canClick) {
        const hit = this.cb.getHoveredId(mx, my);
        this.cb.onClick(hit);
      }
      this.activePointers.delete(e.pointerId);
      canvas.releasePointerCapture?.(e.pointerId);
      this.afterPointerEnd();
    };
    window.addEventListener("pointerup", this.onPointerUp);

    this.onPointerMove = (e: PointerEvent) => {
      if (!this.activePointers.has(e.pointerId)) return;
      e.preventDefault();
      const { mx, my } = this.canvasPoint(e);
      this.activePointers.set(e.pointerId, { mx, my });
      if (this.activePointers.size >= 2) {
        this.updatePinch();
        return;
      }
      if (this.activePointerId !== e.pointerId) return;
      if (!this.isDragging) return;
      const dx = mx - this.lastX, dy = my - this.lastY;
      this.dragDistance += Math.abs(dx) + Math.abs(dy);
      this.cb.onDragVelocity(mx - this.prevMX, my - this.prevMY);
      this.prevMX = mx; this.prevMY = my;
      this.cb.onPan(dx, dy);
      this.lastX = mx; this.lastY = my;
    };
    window.addEventListener("pointermove", this.onPointerMove, { passive: false });

    this.onPointerCancel = (e: PointerEvent) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.delete(e.pointerId);
      canvas.releasePointerCapture?.(e.pointerId);
      this.afterPointerEnd();
    };
    window.addEventListener("pointercancel", this.onPointerCancel);

    canvas.addEventListener("pointermove", (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (this.isDragging) return;
      const { mx, my } = this.canvasPoint(e);
      const hit = this.cb.getHoveredId(mx, my);
      if (hit !== this.hoveredId) {
        this.hoveredId = hit;
        canvas.style.cursor = hit ? "pointer" : "grab";
      }
    });

    canvas.addEventListener("mouseleave", () => {
      this.hoveredId = null;
      canvas.style.cursor = "grab";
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

  private canvasPoint(e: PointerEvent | MouseEvent): { mx: number; my: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { mx: e.clientX - rect.left, my: e.clientY - rect.top };
  }

  private beginPinch(): void {
    const pinch = this.getPinch();
    if (!pinch) return;
    this.isPinching = true;
    this.isDragging = false;
    this.suppressClick = true;
    this.activePointerId = null;
    this.dragDistance = InteractionManager.DRAG_THRESHOLD + 1;
    this.pinchDistance = pinch.distance;
    this.pinchCenterX = pinch.centerX;
    this.pinchCenterY = pinch.centerY;
    this.cb.onDragVelocity(0, 0);
  }

  private updatePinch(): void {
    const pinch = this.getPinch();
    if (!pinch) return;
    if (!this.isPinching || this.pinchDistance <= 0) {
      this.beginPinch();
      return;
    }
    const dx = pinch.centerX - this.pinchCenterX;
    const dy = pinch.centerY - this.pinchCenterY;
    if (dx || dy) {
      this.cb.onPan(dx, dy);
      this.cb.onDragVelocity(dx, dy);
      this.dragDistance += Math.abs(dx) + Math.abs(dy);
    }
    const factor = pinch.distance / this.pinchDistance;
    if (Number.isFinite(factor) && factor > 0) {
      this.cb.onZoom(factor, pinch.centerX, pinch.centerY);
    }
    this.pinchDistance = pinch.distance;
    this.pinchCenterX = pinch.centerX;
    this.pinchCenterY = pinch.centerY;
  }

  private getPinch(): { centerX: number; centerY: number; distance: number } | null {
    const points = Array.from(this.activePointers.values()).slice(0, 2);
    if (points.length < 2) return null;
    const [a, b] = points;
    const dx = b.mx - a.mx;
    const dy = b.my - a.my;
    return {
      centerX: (a.mx + b.mx) / 2,
      centerY: (a.my + b.my) / 2,
      distance: Math.max(12, Math.hypot(dx, dy)),
    };
  }

  private afterPointerEnd(): void {
    if (this.activePointers.size === 0) {
      this.isDragging = false;
      this.isPinching = false;
      this.activePointerId = null;
      this.suppressClick = false;
      return;
    }
    if (this.activePointers.size === 1) {
      const [entry] = Array.from(this.activePointers.entries());
      const [pointerId, point] = entry;
      this.activePointerId = pointerId;
      this.isDragging = true;
      this.isPinching = false;
      this.suppressClick = true;
      this.dragDistance = InteractionManager.DRAG_THRESHOLD + 1;
      this.lastX = point.mx; this.lastY = point.my;
      this.prevMX = point.mx; this.prevMY = point.my;
      this.cb.onDragVelocity(0, 0);
      return;
    }
    this.beginPinch();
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
    if (this.onPointerUp) window.removeEventListener("pointerup", this.onPointerUp);
    if (this.onPointerMove) window.removeEventListener("pointermove", this.onPointerMove);
    if (this.onPointerCancel) window.removeEventListener("pointercancel", this.onPointerCancel);
    this.activePointers.clear();
    this.hideContextMenu();
  }
}
