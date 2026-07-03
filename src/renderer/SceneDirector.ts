/**
 * SceneDirector — orchestrates animation state for the entire graph scene.
 * Pure state machine: emergence, birth, click feedback, unselect, dimming.
 * No rendering — just computes alpha/scale values per frame.
 */
export interface SceneState {
  emergencePhase: number;   // 0=pulse, 1=nodes, 2=edges, 3=complete
  emergenceAlpha: number;
  birthScale: number;
  birthAlpha: number;
  clickScale: number;
  unselectAlpha: number;
  dimAlpha: number;
}

export class SceneDirector {
  private animTime = 0;
  private emergencePhase = 0;
  private emergenceStart = 0;
  private dataReady = false;

  // Click feedback
  private clickNodeId: string | null = null;
  private clickTime = 0;

  // Unselect
  private unselectTime = 0;
  private prevSelectedId: string | null = null;

  // Dimming
  private animatedDim = 1;
  private dimTarget = 1;

  // Birth tracking
  private birthTimes = new Map<string, number>();

  reset(): void {
    this.animTime = 0;
    this.emergencePhase = 0;
    this.emergenceStart = 0;
    this.dataReady = false;
    this.clickNodeId = null;
    this.clickTime = 0;
    this.unselectTime = 0;
    this.prevSelectedId = null;
    this.animatedDim = 1;
    this.dimTarget = 1;
    this.birthTimes.clear();
  }

  setDimTarget(target: number): void {
    this.dimTarget = target;
  }

  onNodeClick(nodeId: string | null): void {
    this.clickNodeId = nodeId;
    this.clickTime = this.animTime;
  }

  onNodeUnselect(prevId: string): void {
    this.prevSelectedId = prevId;
    this.unselectTime = this.animTime;
  }

  recordBirth(nodeId: string, time: number): void {
    if (!this.birthTimes.has(nodeId)) {
      this.birthTimes.set(nodeId, time);
    }
  }

  /**
   * Advance one frame. Returns the computed scene state.
   */
  update(dt: number, hasNodes: boolean): SceneState {
    this.animTime += dt;

    // Emergence
    if (!this.dataReady && hasNodes) {
      this.dataReady = true;
      this.emergenceStart = this.animTime;
      this.emergencePhase = 0;
    }
    const emergenceElapsed = this.dataReady ? this.animTime - this.emergenceStart : 0;
    if (this.dataReady) {
      if (this.emergencePhase === 0 && emergenceElapsed > 0.3) this.emergencePhase = 1;
      if (this.emergencePhase === 1 && emergenceElapsed > 1.8) this.emergencePhase = 2;
      if (this.emergencePhase === 2 && emergenceElapsed > 2.5) this.emergencePhase = 3;
    }

    let emergenceAlpha = 1;
    if (this.emergencePhase === 0) emergenceAlpha = 0; // pulse phase: nodes hidden, loading indicator shown
    else if (this.emergencePhase === 1) {
      emergenceAlpha = Math.min(Math.max(0, (emergenceElapsed - 0.4) / 0.6), 1);
    }

    // Birth scale/alpha (simplified — per-node in practice)
    const birthScale = 1;
    const birthAlpha = 1;

    // Click feedback
    let clickScale = 1;
    if (this.clickNodeId && this.clickTime > 0) {
      const ct = this.animTime - this.clickTime;
      if (ct < 0.12) {
        if (ct < 0.04) clickScale = 1 - 0.08 * (ct / 0.04);
        else clickScale = 0.92 + 0.16 * ((ct - 0.04) / 0.08);
      } else if (ct < 0.16) {
        clickScale = 1.08 - 0.08 * ((ct - 0.12) / 0.04);
      } else {
        this.clickNodeId = null; this.clickTime = 0;
      }
    }

    // Unselect fade
    let unselectAlpha = 1;
    if (this.prevSelectedId && this.unselectTime > 0) {
      const ut = this.animTime - this.unselectTime;
      if (ut < 0.4) unselectAlpha = 1 - ut / 0.4;
      else { this.prevSelectedId = null; this.unselectTime = 0; }
    }

    // Dimming lerp
    this.animatedDim += (this.dimTarget - this.animatedDim) * 0.06;

    return {
      emergencePhase: this.emergencePhase,
      emergenceAlpha,
      birthScale,
      birthAlpha,
      clickScale,
      unselectAlpha,
      dimAlpha: this.animatedDim,
    };
  }
}
