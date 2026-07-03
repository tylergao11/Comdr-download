export type RenderQuality = "standard" | "low";

const STORAGE_KEY = "comdr.renderQuality";

type NavigatorWithHints = Navigator & {
  deviceMemory?: number;
  connection?: {
    saveData?: boolean;
    effectiveType?: string;
  };
};

let cachedQuality: RenderQuality | null = null;

function isRenderQuality(value: string | null): value is RenderQuality {
  return value === "standard" || value === "low";
}

export function getRenderQuality(): RenderQuality {
  if (cachedQuality) return cachedQuality;
  if (typeof window === "undefined") return "standard";

  const params = new URLSearchParams(window.location.search);
  const forcedQuality = params.get("quality");
  if (forcedQuality === "low" || forcedQuality === "lite") {
    cachedQuality = "low";
    return cachedQuality;
  }
  if (forcedQuality === "standard" || forcedQuality === "high") {
    cachedQuality = "standard";
    return cachedQuality;
  }

  const storedQuality = window.localStorage?.getItem(STORAGE_KEY) ?? null;
  if (isRenderQuality(storedQuality)) {
    cachedQuality = storedQuality;
    return cachedQuality;
  }

  const nav = navigator as NavigatorWithHints;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const memory = nav.deviceMemory ?? 0;
  const cores = nav.hardwareConcurrency ?? 0;
  const connection = nav.connection;
  const slowConnection = connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? "");

  if (
    reducedMotion ||
    slowConnection ||
    (memory > 0 && memory <= 4) ||
    (cores > 0 && cores <= 4)
  ) {
    cachedQuality = "low";
    return cachedQuality;
  }

  cachedQuality = "standard";
  return cachedQuality;
}

export function isLowRenderQuality(): boolean {
  return getRenderQuality() === "low";
}

export function setRenderQualityOverride(quality: RenderQuality): void {
  cachedQuality = quality;
  window.localStorage?.setItem(STORAGE_KEY, quality);
  document.documentElement.dataset.renderQuality = quality;

  const url = new URL(window.location.href);
  url.searchParams.set("quality", quality === "low" ? "low" : "standard");
  window.history.replaceState(null, "", url);
}
