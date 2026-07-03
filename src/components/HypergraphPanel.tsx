import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useGraphStore, ALL_EDGE_KINDS, EDGE_KIND_LABELS } from "../stores/graphStore";
import { initPixiEngine, destroyPixiEngine, panToNode } from "../renderer/PixiGraphEngine";
import { NODE_COLORS, DEFAULT_NODE_COLOR, HIDDEN_NODE_KINDS } from "../lib/color";
import { displayKindLabel, displayMetaForGraphNode } from "../lib/entityDisplay";
import StarfieldBackground from "./StarfieldBackground";
import SceneTreeOverlay from "./SceneTreeOverlay";
import DslStream from "./DslStream";
import PerspectiveSwitcher from "./PerspectiveSwitcher";
import PanelCloseButton from "./PanelCloseButton";

const KIND_ICONS: Record<string, string> = {
  document: "✧", node: "✦", component: "◆", script: "⌁", method: "↯", asset: "◇",
};

function lastPathSegment(value: string): string {
  const normalized = value.replace(/\\/g, "/").replace(/\/+$/g, "");
  const segment = normalized.split("/").filter(Boolean).pop();
  return segment || value;
}

function displayNodeName(node: { label: string; path: string }): string {
  const label = node.label.trim();
  if (label && !label.includes("/") && !label.includes("\\")) return label;
  return lastPathSegment(label || node.path);
}

function displayNodePath(node: { label: string; path: string }): string {
  const name = displayNodeName(node);
  const path = node.path.trim();
  if (!path || path === name) return node.label;
  return path;
}

export default function HypergraphPanel() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);
  const engineReady = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(-1);
  const [showHelp, setShowHelp] = useState(false);

  // ? key → help panel
  useEffect(() => {
    function handleHelp(e: KeyboardEvent) {
      if (e.key === '?' && !(e.target as HTMLElement)?.closest('input, textarea')) {
        setShowHelp((p) => !p);
      }
      if (e.key === 'Escape' && showHelp) { setShowHelp(false); }
    }
    window.addEventListener('keydown', handleHelp);
    return () => window.removeEventListener('keydown', handleHelp);
  }, [showHelp]);

  const renderNodes = useGraphStore((s) => s.nodes);
  const fullNodes = useGraphStore((s) => s.fullNodes);
  const loadedCount = useGraphStore((s) => s.loadedCount);
  const totalNodeCount = useGraphStore((s) => s.totalNodeCount);
  const loading = useGraphStore((s) => s.isLoading);
  const simStable = useGraphStore((s) => s.simStable);
  const selectedNodeId = useGraphStore((s) => s.selectedNodeId);
  const selectNode = useGraphStore((s) => s.selectNode);
  const materializeNode = useGraphStore((s) => s.materializeNode);
  const setSearchQuery = useGraphStore((s) => s.setSearchQuery);
  const setSearchResults = useGraphStore((s) => s.setSearchResults);
  const allNodes = fullNodes.length > 0 ? fullNodes : renderNodes;
  const graphProgress = totalNodeCount > 0
    ? Math.min(1, loadedCount / totalNodeCount)
    : renderNodes.length > 0 ? 1 : 0;
  const graphDensity = Math.min(1, renderNodes.length / 480);
  const hypergraphClass = [
    "hypergraph",
    loading ? "hypergraph--loading" : "hypergraph--ready",
    simStable ? "hypergraph--stable" : "hypergraph--settling",
    selectedNodeId ? "hypergraph--selected" : "",
  ].filter(Boolean).join(" ");
  const hypergraphStyle = {
    "--graph-progress": graphProgress,
    "--graph-density": graphDensity,
    "--graph-flow-opacity": 0.38 + graphProgress * 0.28,
    "--graph-stream-opacity": 0.12 + graphDensity * 0.18,
    "--graph-stable-opacity": 0.18 + graphDensity * 0.24,
  } as CSSProperties;

  const results = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    const scored = allNodes
      .filter((n) => !HIDDEN_NODE_KINDS.has(n.kind) && (n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q)))
      .map((n) => {
        const label = n.label.toLowerCase(), path = n.path.toLowerCase();
        let score = 0;
        if (label === q) score = 1000;
        else if (label.startsWith(q)) score = 900;
        else if (path === q) score = 800;
        else if (path.startsWith(q)) score = 700;
        else if (label.includes(q)) score = 600 - label.length;
        else if (path.includes(q)) score = 500 - path.length;
        return { node: n, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 20);
    return scored.map((s) => s.node);
  }, [allNodes, query]);

  useEffect(() => {
    setSearchQuery(query);
    setSearchResults(results);
  }, [query, results, setSearchQuery, setSearchResults]);

  function highlightText(text: string, q: string): ReactNode {
    if (!q.trim()) return text;
    const lower = text.toLowerCase(), qi = lower.indexOf(q.toLowerCase());
    if (qi < 0) return text;
    return (
      <>{text.slice(0, qi)}<mark className="search-highlight">{text.slice(qi, qi + q.length)}</mark>{text.slice(qi + q.length)}</>
    );
  }

  // Ctrl+F / Cmd+F → focus search
  useEffect(() => {
    function handleGlobalKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    }
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  const navigateTo = useCallback(
    (nodeId: string) => {
      const isNodeRendered = useGraphStore.getState().nodeIdSet.has(nodeId);
      if (!isNodeRendered) materializeNode(nodeId);
      selectNode(nodeId);
      window.setTimeout(() => panToNode(nodeId), 80);
      setShowDropdown(false);
      setQuery("");
    },
    [materializeNode, selectNode],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((p) => Math.min(p + 1, results.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((p) => Math.max(p - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (selectedIdx >= 0 && results[selectedIdx]) navigateTo(results[selectedIdx].id);
        else if (results.length === 1) navigateTo(results[0].id);
      } else if (e.key === "Escape") {
        setShowDropdown(false);
        setQuery("");
      }
    },
    [results, selectedIdx, navigateTo],
  );

  // ── Engine lifecycle ──
  useEffect(() => {
    const container = canvasRef.current;
    if (!container || initialized.current) return;
    initialized.current = true;

    const init = async () => {
      if (!canvasRef.current) return;
      engineReady.current = true;
      try {
        await initPixiEngine(canvasRef.current);
      } catch (err: any) {
        console.error("[HypergraphPanel] initPixiEngine failed:", err?.message ?? String(err));
        engineReady.current = false;
      }
    };
    init();

    return () => {
      if (engineReady.current) destroyPixiEngine();
      initialized.current = false;
      engineReady.current = false;
    };
  }, []);

  return (
    <div className={hypergraphClass} style={hypergraphStyle}>
      <StarfieldBackground variant="app" />

      {/* Perspective Switcher */}
      <PerspectiveSwitcher />

      {/* Search */}
      <div className="hypergraph__search observatory-search">
        <div className="hypergraph__search-input-wrapper glass-surface">
          <span className="hypergraph__search-icon">{'⌕'}</span>
          <input
            ref={searchInputRef}
            className="hypergraph__search-input"
            type="text"
            value={query}
            placeholder="搜索星体…"
            onChange={(e) => { setQuery(e.target.value); setShowDropdown(e.target.value.trim().length > 0); setSelectedIdx(-1); }}
            onFocus={() => { if (query.trim()) setShowDropdown(true); }}
            onBlur={() => setTimeout(() => setShowDropdown(false), 150)}
            onKeyDown={handleKeyDown}
            spellCheck={false}
          />
          {query && (
            <button className="hypergraph__search-clear" onClick={() => { setQuery(""); searchInputRef.current?.focus(); }}>{'✕'}</button>
          )}
        </div>

        {showDropdown && results.length > 0 && (
          <div className="hypergraph__search-dropdown glass-surface">
            {results.map((node, idx) => (
              <div
                key={node.id}
                className={`hypergraph__search-item${idx === selectedIdx ? " hypergraph__search-item--active" : ""}`}
                onClick={() => navigateTo(node.id)}
                onMouseEnter={() => setSelectedIdx(idx)}
              >
                <span className="hypergraph__search-item-icon" style={{ color: displayMetaForGraphNode(node).accent || NODE_COLORS[node.kind] || DEFAULT_NODE_COLOR }}>
                  {displayMetaForGraphNode(node).icon || KIND_ICONS[node.kind] || "●"}
                </span>
                <div className="hypergraph__search-item-info">
                  <span className="hypergraph__search-item-label">{highlightText(displayNodeName(node), query)}</span>
                  <span className="hypergraph__search-item-path">{highlightText(displayNodePath(node), query)}</span>
                </div>
                <span className="hypergraph__search-item-kind">{displayKindLabel(node.kind)}</span>
              </div>
            ))}
            <div className="hypergraph__search-meta">
              {results.length >= 20 ? "展示前 20 个结果" : `${results.length} 个结果`}
            </div>
          </div>
        )}
        {showDropdown && query.trim() && results.length === 0 && (
          <div className="hypergraph__search-dropdown glass-surface">
            <div className="hypergraph__search-empty">未找到匹配星体</div>
          </div>
        )}
      </div>

      {/* Canvas */}
      <div ref={canvasRef} className="hypergraph__canvas" />

      {/* Overlays on top of canvas */}
      <SceneTreeOverlay />
      <DslStream />

      <NodeCount />

      {/* Help panel */}
      {showHelp && (
        <div className="help-panel glass-surface" onClick={() => setShowHelp(false)}>
          <div className="help-panel__inner" onClick={(e) => e.stopPropagation()}>
            <div className="help-panel__title">⌨ 快捷键</div>
            <div className="help-panel__grid">
              <span>Ctrl+F</span><span>搜索星体</span>
              <span>↑↓</span><span>导航搜索结果</span>
              <span>Enter</span><span>跳转到节点</span>
              <span>Escape</span><span>关闭弹窗 / 清空搜索</span>
              <span>滚轮</span><span>缩放 (0.15x ~ 6x)</span>
              <span>拖拽</span><span>平移画布</span>
              <span>?</span><span>显示此帮助</span>
            </div>
            <PanelCloseButton onClick={() => setShowHelp(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

function NodeCount() {
  const nodeCount = useGraphStore((s) => {
    return s.nodes.filter((n) => !HIDDEN_NODE_KINDS.has(n.kind)).length;
  });
  const totalNodeCount = useGraphStore((s) => s.totalNodeCount);
  const edgeCount = useGraphStore((s) => s.edges.length);
  const hiddenNodeCount = useGraphStore((s) => s.hiddenNodeCount);
  return (
    <div className="hypergraph__badge glass-surface">
      ✦ {nodeCount}/{totalNodeCount || nodeCount} 颗星 · {edgeCount} 条星轨{hiddenNodeCount > 0 ? ` · 隐藏 ${hiddenNodeCount}` : ""}
    </div>
  );
}
