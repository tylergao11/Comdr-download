export type RenderQuality = "standard" | "low";

const SESSION_KEY = "comdr.renderQuality";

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

function removeLegacyQualityParam(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("quality")) return;
  url.searchParams.delete("quality");
  window.history.replaceState(null, "", url);
}

export function getRenderQuality(): RenderQuality {
  if (cachedQuality) return cachedQuality;
  if (typeof window === "undefined") return "standard";

  removeLegacyQualityParam();
  window.localStorage?.removeItem(SESSION_KEY);

  const storedQuality = window.sessionStorage?.getItem(SESSION_KEY) ?? null;
  if (isRenderQuality(storedQuality)) {
    cachedQuality = storedQuality;
    return cachedQuality;
  }

  const nav = navigator as NavigatorWithHints;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const memory = nav.deviceMemory ?? 0;
  const connection = nav.connection;
  const slowConnection = connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? "");

  if (
    reducedMotion ||
    slowConnection ||
    (memory > 0 && memory <= 2)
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
  window.localStorage?.removeItem(SESSION_KEY);
  window.sessionStorage?.setItem(SESSION_KEY, quality);
  document.documentElement.dataset.renderQuality = quality;
  removeLegacyQualityParam();
}
