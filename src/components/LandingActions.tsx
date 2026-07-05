import { useEffect, useRef, useState } from "react";
import PanelCloseButton from "./PanelCloseButton";

// ── 从构建时注入的下载清单读取 ──
const downloads: ComdrDownloadFile[] =
  typeof __COMDR_DOWNLOADS__ !== "undefined" ? __COMDR_DOWNLOADS__ : [];

const viewDownload = downloads.find((d) => d.kind === "view");
const bridgeDownload = downloads.find((d) => d.kind === "bridge");
// CLI 走 npm，离线 zip 仅作为补充

const VIEW_SETUP_URL = viewDownload?.url ?? "";
const VIEW_VERSION = viewDownload?.version ?? "";

const CLI_NPM_PACKAGE = "@tylergao11/comdr";

const CLI_INSTALL_COMMANDS = [
  `npm install -g ${CLI_NPM_PACKAGE}`,
  "cd <Cocos项目根目录>",
  "comdr install --project .",
] as const;

const DOWNLOAD_NOTES = [
  "View 桌面应用为全局安装，双击启动后选择 Cocos 项目工作区即可。",
  "安装命令会写入 .mcp.json，并把 Bridge 安装到当前 Cocos 项目的 extensions/comdr-cocos-bridge。",
  "comdr server 是 MCP stdio 入口，由 Codex、Claude Desktop 等 MCP 客户端启动；不要在终端里手动运行。",
  "如果客户端已经打开，安装后重启或重新加载客户端，才能看到 comdr-write / comdr-graph。",
] as const;

const CAPABILITIES = [
  {
    title: "真实工程证据层",
    text: "把 Cocos 场景树、Prefab、脚本方法、资源引用和影响链投成星图，让 AI 动手前先看见工程事实。",
  },
  {
    title: "编辑器写入层",
    text: "comdr-write 把自然语言意图落到节点、组件、属性和资源槽位，再通过 Gateway 写入真实 Cocos 编辑器。",
  },
  {
    title: "上下文缓存层",
    text: "稳定复用图证据、执行报告和 doc-diff，让聪明模型更便宜，也让弱模型拿到足够上下文后变聪明。",
  },
  {
    title: "LLM协作层",
    text: "外部任意LLM负责判断、代码和失败策略；Comdr 负责本地工程证据、写入边界、结果同步和可复核轨迹。",
  },
] as const;

function formatSize(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1_024) return `${Math.round(bytes / 1_024)} KB`;
  return `${bytes} B`;
}

interface Props {
  className?: string;
}

export default function LandingActions({ className = "" }: Props) {
  const [panel, setPanel] = useState<"downloads" | "about" | null>(null);
  const [copied, setCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const togglePanel = (next: "downloads" | "about") => {
    setPanel((current) => (current === next ? null : next));
    setCopied(false);
  };

  const installSnippet = CLI_INSTALL_COMMANDS.join("\n");

  const copyInstallSnippet = async () => {
    try {
      await navigator.clipboard.writeText(installSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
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
        className={`landing-actions__btn landing-actions__btn--primary${
          panel === "downloads" ? " landing-actions__btn--active" : ""
        }`}
        onClick={() => togglePanel("downloads")}
        title="下载 Comdr"
      >
        下载
      </button>
      <button
        className={`landing-actions__btn${
          panel === "about" ? " landing-actions__btn--active" : ""
        }`}
        onClick={() => togglePanel("about")}
        title="了解 Comdr"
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
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            aria-hidden="true"
          />
          <div className={`landing-popover landing-popover--${panel}`}>
            <PanelCloseButton onClick={() => setPanel(null)} />
            {panel === "downloads" ? (
              <>
                <div className="landing-popover__eyebrow">Download</div>
                <h2>安装 Comdr</h2>

                {/* ── View 桌面应用（主要） ── */}
                <div className="landing-popover__section">
                  <h3>
                    Comdr View
                    {VIEW_VERSION && (
                      <span className="landing-popover__version">v{VIEW_VERSION}</span>
                    )}
                  </h3>
                  <p>
                    全局安装的桌面应用。双击启动，选择 Cocos 项目工作区后即可浏览星图、执行写入。
                  </p>
                  {viewDownload ? (
                    <a
                      className="landing-popover__dl-btn"
                      href={VIEW_SETUP_URL}
                      download={viewDownload.file}
                    >
                      下载 Comdr View 安装包
                      <span className="landing-popover__dl-size">
                        {formatSize(viewDownload.size)}
                      </span>
                    </a>
                  ) : (
                    <p className="landing-popover__note-muted">
                      安装包暂未就绪，请稍后刷新页面。
                    </p>
                  )}
                </div>

                <hr className="landing-popover__divider" />

                {/* ── MCP 集成（补充） ── */}
                <div className="landing-popover__section">
                  <h3>MCP 集成</h3>
                  <p>
                    供 Codex、Claude Desktop 等 MCP 客户端使用。先全局安装 CLI，然后在 Cocos
                    项目根目录执行安装命令，MCP 客户端会按配置自动启动 Comdr。
                  </p>
                  <div
                    className="landing-popover__terminal"
                    role="group"
                    aria-label="Comdr npm install commands"
                  >
                    <div className="landing-popover__terminal-bar">
                      <span>npm</span>
                      <button type="button" onClick={copyInstallSnippet}>
                        {copied ? "已复制" : "复制"}
                      </button>
                    </div>
                    <pre>
                      {CLI_INSTALL_COMMANDS.map((command) => (
                        <code key={command}>{command}</code>
                      ))}
                    </pre>
                  </div>
                </div>

                <div className="landing-popover__notes">
                  {DOWNLOAD_NOTES.map((note) => (
                    <p key={note}>{note}</p>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="landing-popover__eyebrow">Why Comdr</div>
                <h2>让 AI 真正进入 Cocos 工程</h2>
                <p>
                  Comdr 补上模型在真实 Cocos
                  游戏项目里最缺的三件事：工程证据、编辑器写入和可复用上下文。
                </p>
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
          </div>
        </>
      )}
    </div>
  );
}
