import { useEffect, useRef, useState } from "react";
import PanelCloseButton from "./PanelCloseButton";

const downloads: ComdrDownloadFile[] =
  typeof __COMDR_DOWNLOADS__ !== "undefined" ? __COMDR_DOWNLOADS__ : [];

const viewDownload = downloads.find((d) => d.kind === "view");

const VIEW_SETUP_URL = viewDownload?.url ?? "";
const VIEW_VERSION = viewDownload?.version ?? "";

function formatSize(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1_024) return `${Math.round(bytes / 1_024)} KB`;
  return `${bytes} B`;
}

const CAPABILITIES = [
  { title: "构建世界模型", text: "把场景树、Prefab、脚本方法、资源引用和影响链编织成一张星图，让模型感知真实的游戏世界。" },
  { title: "理解模糊意图", text: "意图即可驱动开发，无需专业术语。" },
  { title: "安全的编辑器写入", text: "与 Cocos 引擎严格对接，每一轮写入都精确到位。" },
  { title: "敏捷响应", text: "依靠星图快速定位节点、依赖与影响链，批量执行，等待不再是烦恼。" },
  { title: "Token 轻量化", text: '将"聪明"从高级模型中移入系统，使轻量模型具备同等能力。' },
] as const;

type Panel = "about" | "downloads";

interface Props {
  className?: string;
}

export default function LandingActions({ className = "" }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [copied, setCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const togglePanel = (next: Panel) => {
    setPanel((current) => (current === next ? null : next));
    setCopied(false);
  };

  const copyMCP = async () => {
    try {
      await navigator.clipboard.writeText(
        "npm install -g @tylergao11/comdr\ncd <Cocos项目根目录>\ncomdr install --project ."
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    if (!panel) return;

    const closeIfOutside = (event: PointerEvent) => {
      const root = rootRef.current;
      if (!root || !event.target) return;
      if (root.contains(event.target as Node)) return;
      setPanel(null);
      event.preventDefault();
      event.stopPropagation();
    };

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanel(null);
    };

    document.addEventListener("pointerdown", closeIfOutside, true);
    document.addEventListener("keydown", closeOnEscape, true);
    return () => {
      document.removeEventListener("pointerdown", closeIfOutside, true);
      document.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [panel]);

  return (
    <div
      ref={rootRef}
      className={`landing-actions ${className}`.trim()}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <button
        className={`landing-actions__btn landing-actions__btn--primary${panel === "downloads" ? " landing-actions__btn--active" : ""}`}
        onClick={() => togglePanel("downloads")}
      >
        下载
      </button>
      <button
        className={`landing-actions__btn${panel === "about" ? " landing-actions__btn--active" : ""}`}
        onClick={() => togglePanel("about")}
      >
        介绍
      </button>

      {panel && (
        <>
          <div
            className="landing-actions__dismiss-layer"
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setPanel(null);
            }}
            aria-hidden="true"
          />
          <div className={`landing-popover landing-popover--${panel}`}>
            <PanelCloseButton onClick={() => setPanel(null)} />

            {panel === "about" && (
              <>
                <div className="landing-popover__eyebrow">Why Comdr</div>
                <p className="landing-popover__tagline">聪明&amp;轻量</p>
                <div className="landing-popover__capabilities">
                  {CAPABILITIES.map((item, index) => (
                    <div key={item.title} className="landing-popover__capability">
                      <span>{String(index + 1).padStart(2, "0")}</span>
                      <div>
                        <strong>{item.title}</strong>
                        <p>{item.text}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {panel === "downloads" && (
              <>
                <div className="landing-popover__eyebrow">Download</div>
                <h2>安装 Comdr</h2>

                <div className="landing-popover__section">
                  <h3>
                    Comdr View
                    {VIEW_VERSION && <span className="landing-popover__version">v{VIEW_VERSION}</span>}
                  </h3>
                  <p>桌面应用。启动后选择 Cocos 项目，星图和执行写入都在这里。</p>
                  {viewDownload ? (
                    <a className="landing-popover__dl-btn" href={VIEW_SETUP_URL} download={viewDownload.file}>
                      下载 Comdr View 安装包
                      <span className="landing-popover__dl-size">{formatSize(viewDownload.size)}</span>
                    </a>
                  ) : (
                    <p className="landing-popover__note-muted">安装包暂未就绪，请稍后刷新页面。</p>
                  )}
                </div>

                <hr className="landing-popover__divider" />

                <div className="landing-popover__section">
                  <h3>MCP 集成</h3>
                  <p>供 Codex、Claude Desktop 等客户端接入。安装后 MCP 客户端自动启动 Comdr。</p>
                  <div className="landing-popover__terminal" role="group">
                    <div className="landing-popover__terminal-bar">
                      <span>npm</span>
                      <button type="button" onClick={copyMCP}>
                        {copied ? "已复制" : "复制"}
                      </button>
                    </div>
                    <pre>
                      <code>npm install -g @tylergao11/comdr</code>
                      <code>cd &lt;Cocos项目根目录&gt;</code>
                      <code>comdr install --project .</code>
                    </pre>
                  </div>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
