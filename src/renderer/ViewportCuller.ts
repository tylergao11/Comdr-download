/**
 * ViewportCuller — spatial grid for fast viewport queries.
 * Ported from GraphCanvas.tsx gridKey / rebuildNodeGrid / queryViewport / queryPoint.
 */
export class ViewportCuller {
  private grid = new Map<number, number[]>();
  private cellSize: number;
  private tempSeen = new Set<number>();

  constructor(cellSize = 200) {
    this.cellSize = cellSize;
  }

  private key(x: number, y: number): number {
    return Math.floor(x / this.cellSize) * 100_000 + Math.floor(y / this.cellSize);
  }

  /** Build grid from an array of {x,y} positions (index = node index). */
  buildGrid(positions: Array<{ x: number; y: number }>): void {
    this.grid.clear();
    for (let i = 0; i < positions.length; i++) {
      const k = this.key(positions[i].x, positions[i].y);
      let cell = this.grid.get(k);
      if (!cell) { cell = []; this.grid.set(k, cell); }
      cell.push(i);
    }
  }

  /** Get all node indices within the viewport rectangle. */
  queryViewport(vx1: number, vy1: number, vx2: number, vy2: number): number[] {
    const result: number[] = [];
    this.tempSeen.clear();
    const scx = Math.floor(vx1 / this.cellSize) - 1;
    const ecx = Math.floor(vx2 / this.cellSize) + 1;
    const scy = Math.floor(vy1 / this.cellSize) - 1;
    const ecy = Math.floor(vy2 / this.cellSize) + 1;
    for (let cx = scx; cx <= ecx; cx++) {
      for (let cy = scy; cy <= ecy; cy++) {
        const cell = this.grid.get(cx * 100_000 + cy);
        if (!cell) continue;
        for (const idx of cell) {
          if (!this.tempSeen.has(idx)) {
            this.tempSeen.add(idx);
            result.push(idx);
          }
        }
      }
    }
    return result;
  }

  /** Get all node indices within a circle of given radius around (px, py). */
  queryPoint(px: number, py: number, radius: number): number[] {
    return this.queryViewport(px - radius, py - radius, px + radius, py + radius);
  }
}
