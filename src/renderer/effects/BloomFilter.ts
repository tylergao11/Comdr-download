/**
 * BloomEffect — post-processing glow.
 *
 * The full PixiJS BloomFilter lives in @pixi/filter-bloom (separate package).
 * Until that dependency exists, this class only gates explicit glow layers.
 *
 * For now: controls glow intensity through the existing edge/node glow layers.
 * Can be upgraded to a real GPU bloom pass later.
 */
export class BloomEffect {
  private _strength = 0.5;
  private _blur = 2;
  private _quality = 4;

  get strength(): number { return this._strength; }
  set strength(v: number) { this._strength = v; }

  get blur(): number { return this._blur; }
  set blur(v: number) { this._blur = v; }

  get quality(): number { return this._quality; }
  set quality(v: number) { this._quality = v; }

  get enabled(): boolean { return this._strength > 0; }

  setEnabled(v: boolean): void {
    this._strength = v ? 0.5 : 0;
    this._blur = v ? 2 : 0.5;
  }

  setMode(mode: string): void {
    switch (mode) {
      case "panorama": this.setEnabled(false); break;
      case "explore": this._strength = 0.3; this._blur = 1; break;
      case "focus": this._strength = 0.6; this._blur = 2; break;
    }
  }

  destroy(): void {}
}
