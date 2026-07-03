import { useEffect, useRef, useState } from "react";
import { HIDDEN_NODE_KINDS } from "../lib/color";
import { getRenderQuality, setRenderQualityOverride, type RenderQuality } from "../lib/render-quality";
import { useGraphStore } from "../stores/graphStore";
import { useSessionStore, agentStatus } from "../stores/sessionStore";
import { useTokenStore } from "../stores/tokenStore";
import { fmt } from "./TokenDashboard";

const STATUS_COLORS: Record<string, string> = {
  green: "rgba(200,215,235,0.76)",
  yellow: "rgba(228,232,240,0.68)",
  red: "var(--status-err)",
};

export default function StatusBar() {
  const sessionStatus = useSessionStore((s) => s.sessionStatus);
  const hasRecentError = useSessionStore((s) => s.hasRecentError);
  const promptTokens = useTokenStore((s) => s.promptTokens);
  const completionTokens = useTokenStore((s) => s.completionTokens);
  const cacheHitTokens = useTokenStore((s) => s.cacheHitTokens);
  const cacheMissTokens = useTokenStore((s) => s.cacheMissTokens);
  const visibleNodeCount = useGraphStore((s) => s.nodes.filter((n) => !HIDDEN_NODE_KINDS.has(n.kind)).length);
  const totalNodeCount = useGraphStore((s) => s.totalNodeCount);
  const edgeCount = useGraphStore((s) => s.edges.length);

  const status = agentStatus(sessionStatus, hasRecentError);

  const prevStatus = useRef(status);
  const mounted = useRef(false);
  const [pulse, setPulse] = useState(false);
  const [renderQuality, setRenderQuality] = useState<RenderQuality>(() => getRenderQuality());

  // ── Agent status pulse ──
  useEffect(() => {
    if (mounted.current && prevStatus.current !== status) {
      setPulse(true);
      const timer = setTimeout(() => setPulse(false), 600);
      prevStatus.current = status;
      return () => clearTimeout(timer);
    }
    mounted.current = true;
    prevStatus.current = status;
  }, [status]);

  const dotColor = STATUS_COLORS[status] || STATUS_COLORS.green;
  const dotShadow = pulse
    ? `0 0 14px ${dotColor}`
    : `0 0 6px ${dotColor}`;

  const switchRenderQuality = (quality: RenderQuality) => {
    if (quality === renderQuality) return;
    setRenderQuality(quality);
    setRenderQualityOverride(quality);
    window.setTimeout(() => window.location.reload(), 80);
  };

  return (
    <div className="statusbar">
      <span
        className={`statusbar__dot${pulse ? " statusbar__dot--pulse" : ""}`}
        style={{
          background: dotColor,
          boxShadow: dotShadow,
        }}
      />
      <span className="statusbar__quality" role="group" aria-label="渲染质量">
        <button
          type="button"
          className={`statusbar__quality-option${renderQuality === "enhanced" ? " statusbar__quality-option--active" : ""}`}
          onClick={() => switchRenderQuality("enhanced")}
          title="增强效果"
        >
          增强
        </button>
        <button
          type="button"
          className={`statusbar__quality-option${renderQuality === "standard" ? " statusbar__quality-option--active" : ""}`}
          onClick={() => switchRenderQuality("standard")}
          title="标准性能"
        >
          标准
        </button>
      </span>

      {visibleNodeCount > 0 && (
        <span className="statusbar__graph-count">
          ✦ {visibleNodeCount}/{totalNodeCount || visibleNodeCount} 颗星 · {edgeCount} 条星轨
        </span>
      )}

      {(promptTokens > 0 || completionTokens > 0) && (
        <span className="statusbar__meta">
          <span title="输入 + 输出 tokens">{fmt(promptTokens + completionTokens)}</span>
          {cacheHitTokens > 0 && (
            <span title="缓存命中 / 未命中"> · ⊘{fmt(cacheHitTokens)}/{fmt(cacheMissTokens)}</span>
          )}
        </span>
      )}
    </div>
  );
}
