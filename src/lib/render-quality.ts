export type RenderQuality = "enhanced" | "standard";

const SESSION_KEY = "comdr.renderQuality.v2";
const LEGACY_STORAGE_KEY = "comdr.renderQuality";

let cachedQuality: RenderQuality | null = null;

function isRenderQuality(value: string | null): value is RenderQuality {
  return value === "enhanced" || value === "standard";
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
  window.localStorage?.removeItem(LEGACY_STORAGE_KEY);
  window.sessionStorage?.removeItem(LEGACY_STORAGE_KEY);

  const storedQuality = window.sessionStorage?.getItem(SESSION_KEY) ?? null;
  if (isRenderQuality(storedQuality)) {
    cachedQuality = storedQuality;
    return cachedQuality;
  }

  cachedQuality = "standard";
  return cachedQuality;
}

export function isStandardRenderQuality(): boolean {
  return getRenderQuality() === "standard";
}

export function setRenderQualityOverride(quality: RenderQuality): void {
  cachedQuality = quality;
  window.localStorage?.removeItem(LEGACY_STORAGE_KEY);
  window.sessionStorage?.removeItem(LEGACY_STORAGE_KEY);
  window.sessionStorage?.setItem(SESSION_KEY, quality);
  document.documentElement.dataset.renderQuality = quality;
  removeLegacyQualityParam();
}
