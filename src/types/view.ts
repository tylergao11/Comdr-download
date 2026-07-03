export type AppPhase = "workspace" | "ready";

export const EMERGE_MIN_STAGE_MS: Record<number, number> = {
  1: 200,
  2: 600,
  3: 1200,
};
