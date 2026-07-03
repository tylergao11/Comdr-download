// ============================================================
// SceneTreeOverlay — 左侧文档树 + 右侧属性面板+证据链
//
// 左: 场景树（纯结构，点击箭头展开/折叠，点击节点名选中）
// 右: 上半属性面板 + 下半证据链
// ============================================================

import { useEffect, useMemo, useState } from "react";
import { useGraphStore } from "../stores/graphStore";
import { useDocumentStore, type SerializedCompiledNode } from "../stores/documentStore";
import { useSessionStore } from "../stores/sessionStore";
import type { GraphEdge } from "../stores/graphStore";
import { displayKindLabel, displayMetaForGraphNode, displayRoleForGraphNode, entityDisplayMeta } from "../lib/entityDisplay";
import { convertFileSrc } from "@tauri-apps/api/core";

// ═══════════════════════ 类型 ═══════════════════════

interface TreeNode {
  id: string;
  label: string;
  kind: string;
  children: TreeNode[];
}

interface PropEntry {
  key: string;
  value: string;
}

interface DetailBlock {
  title: string;
  items: string[];
}

interface DemoSpritePreview {
  title: string;
  meta: string[];
}

// ═══════════════════════ 图标映射 ═══════════════════════

const NODE_ICON: Record<string, string> = {
  document: "✧", node: "✦", component: "◆", script: "⌁", method: "↯", asset: "◇",
  resourcePath: "○", event: "⚡", stateField: "⊡",
};

const COMPACT_PANEL_QUERY = "(max-width: 640px), (orientation: portrait) and (max-width: 820px)";

function isCompactPanelLayout(): boolean {
  return typeof window !== "undefined" && window.matchMedia(COMPACT_PANEL_QUERY).matches;
}

// ═══════════════════════ 工具 ═══════════════════════

const INTERNAL_KEYS = new Set([
  "__id__", "__type__", "_id", "_name", "__prefab", "__editorExtras__",
  "node", "_uuid", "_objFlags", "__node_ref__", "__component_ref__",
]);

function isVisibleKey(k: string): boolean {
  if (INTERNAL_KEYS.has(k)) return false;
  if (k.startsWith("_")) return false;
  return true;
}

function fmtVal(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "✓" : "✗";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === "string") return v.length > 80 ? v.slice(0, 80) + "…" : v;
  if (Array.isArray(v)) {
    if (v.length === 0) return "[]";
    if (v.every((x) => typeof x === "number")) {
      return `(${v.map((x) => fmtVal(x)).join(", ")})`;
    }
    return v.slice(0, 4).map((x) => fmtVal(x)).join(", ") + (v.length > 4 ? ` …+${v.length - 4}` : "");
  }
  if (typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>).filter(([k]) => isVisibleKey(k));
    if (entries.length === 0) return "{}";
    if (entries.length <= 2) return entries.map(([k, val]) => `${k}: ${fmtVal(val)}`).join(", ");
    return `{${entries.length} props}`;
  }
  return String(v);
}

function uniqueStrings(items: string[]): string[] {
  return [...new Set(items.filter(Boolean))];
}

function methodText(name: string): string {
  return name.includes("(") ? name : `${name}()`;
}

function cappedItems(items: string[], max: number): string[] {
  if (items.length <= max) return items;
  return [...items.slice(0, max), `… +${items.length - max}`];
}

const FALLBACK_SCRIPT_METHODS: Record<string, string[]> = {
  Cat: ["start()", "onKeyDown()", "onKeyUp()", "computeMoveDir()", "applyRainbowColor()"],
  GameManager: ["start()", "update()", "spawnWave()", "checkCollisions()", "onRestart()"],
  main: ["start()", "onClick()"],
  RainbowItem: ["start()", "update()", "expire()"],
  Star: ["update()", "onCollect()", "fadeOut()"],
};

const SCRIPT_FILE_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/i;
const ENGINE_SCRIPT_RE = /(^|[/\\:@])(?:cc|cocos|engine|internal|builtin|node_modules|library|packages[/\\]engine)(?:[/\\:.@]|$)/i;

function nodeText(node: { id?: string; label?: string; path?: string } | undefined): string {
  if (!node) return "";
  return `${node.id || ""} ${node.label || ""} ${node.path || ""}`;
}

function scriptAssetKey(node: { id?: string; label?: string; path?: string } | undefined): string {
  const raw = node?.path || node?.id || node?.label || "";
  return raw
    .replace(/^script:/, "")
    .replace(/^asset:/, "")
    .replace(/^db:\/\/assets\//, "")
    .replace(/^assets\//, "");
}

function isUserScriptLikeNode(node: { kind?: string; id?: string; label?: string; path?: string } | undefined): boolean {
  if (!node) return false;
  const text = nodeText(node);
  if (ENGINE_SCRIPT_RE.test(text) || /^cc\./i.test(node.label || "")) return false;
  if (node.kind === "script") return true;
  if (node.kind !== "asset") return false;
  return SCRIPT_FILE_RE.test(text) || /^asset:.*\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(node.id || "");
}

function buildDemoSpritePreview(label: string): DemoSpritePreview {
  const lower = label.toLowerCase();
  if (lower.includes("mtl") || lower.includes("material")) {
    return {
      title: "材质 / Sprite 引用",
      meta: ["预览: 漫反射贴图", "用途: 场景节点渲染", "状态: 已绑定引用"],
    };
  }
  return {
    title: "Sprite 预览",
    meta: ["尺寸: 128 x 128", "透明通道: 已识别", "用途: UI / 节点渲染"],
  };
}

// ═══════════════════════ 主组件 ═══════════════════════

export default function SceneTreeOverlay() {
  const selectedNodeId = useGraphStore((s) => s.selectedNodeId);
  const nodes = useGraphStore((s) => s.nodes);
  const edges = useGraphStore((s) => s.edges);
  const selectNode = useGraphStore((s) => s.selectNode);

  // 从文档树获取真实属性值
  const docTreeRoot = useDocumentStore((s) => s.treeRoot);
  const docPath = useDocumentStore((s) => s.docPath);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [showTree, setShowTree] = useState(false);
  const [detailCollapsed, setDetailCollapsed] = useState(false);

  // ── 索引 ──
  const { nodeById, parentOf, childrenOf, compEdgesOf, refEdgesOf } = useMemo(() => {
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const parentOf = new Map<string, string>();
    const childrenOf = new Map<string, string[]>();
    const compEdgesOf = new Map<string, GraphEdge[]>();
    const refEdgesOf = new Map<string, GraphEdge[]>();

    for (const e of edges) {
      if (e.kind === "belongsTo") {
        parentOf.set(e.source, e.target);
        const list = childrenOf.get(e.target) || [];
        list.push(e.source);
        childrenOf.set(e.target, list);
      }
      if (e.kind === "hasComp") {
        const list = compEdgesOf.get(e.target) || [];
        list.push(e);
        compEdgesOf.set(e.target, list);
      }
      if (e.kind === "refs") {
        const list = refEdgesOf.get(e.source) || [];
        list.push(e);
        refEdgesOf.set(e.source, list);
      }
    }
    return { nodeById, parentOf, childrenOf, compEdgesOf, refEdgesOf };
  }, [nodes, edges]);

  const selectedNode = nodeById.get(selectedNodeId || "");
  const selectedKind = selectedNode?.kind;

  // ── 资产预览路径 ──
  const assetPreviewUrl = useMemo(() => {
    if (selectedKind !== "asset") return null;
    const assetPath = nodeById.get(selectedNodeId || "")?.path
      || nodeById.get(selectedNodeId || "")?.id || "";
    const rel = assetPath.replace(/^db:\/\/assets\//, "").replace(/^assets\//, "");
    if (!rel) return null;
    const ext = rel.split(".").pop()?.toLowerCase() || "";
    if (!["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp"].includes(ext)) return null;
    const projectPath = useSessionStore.getState().projectPath;
    if (!projectPath) return null;
    const fsPath = `${projectPath.replace(/\\/g, "/")}/assets/${rel}`;
    if (!("__TAURI_INTERNALS__" in window || "__TAURI__" in window)) return null;
    return convertFileSrc(fsPath);
  }, [selectedNodeId, selectedKind, nodeById]);

  // ── 文档根 ──
  const docRoot = useMemo(() => {
    if (!selectedNodeId) return null;
    let current = selectedNodeId;
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      visited.add(current);
      const p = parentOf.get(current);
      if (!p) break;
      current = p;
    }
    return current;
  }, [selectedNodeId, parentOf]);

  // ── 完整文档树 ──
  const tree = useMemo<TreeNode | null>(() => {
    if (!docRoot) return null;
    function build(id: string, visited: Set<string>): TreeNode {
      visited.add(id);
      const node = nodeById.get(id);
      const childIds = childrenOf.get(id) || [];
      return {
        id,
        label: node?.label || id,
        kind: node?.kind || "unknown",
        children: childIds.filter((cid) => !visited.has(cid)).map((cid) => build(cid, visited)),
      };
    }
    return build(docRoot, new Set());
  }, [docRoot, nodeById, childrenOf]);

  // ── 在文档编译树中查找匹配节点（按 fileId） ──
  const compiledNode = useMemo<SerializedCompiledNode | null>(() => {
    if (!selectedNodeId || !docTreeRoot) return null;
    function find(node: SerializedCompiledNode): SerializedCompiledNode | null {
      if (node.fileId === selectedNodeId) return node;
      for (const child of node.children) {
        const found = find(child);
        if (found) return found;
      }
      return null;
    }
    return find(docTreeRoot);
  }, [selectedNodeId, docTreeRoot]);

  // ── 依赖清单 ──
  const deps = useMemo(() => {
    if (!selectedNodeId) return { scripts: [] as string[], assets: [] as string[], comps: [] as Array<{ id: string; label: string; typeOf: string; refs: string[]; isEngine: boolean }> };
    const kind = nodeById.get(selectedNodeId)?.kind || "";

    // 收集该节点下的所有组件
    const compIds = new Set<string>();
    if (kind === "document") {
      const collect = (nid: string, visited: Set<string>) => {
        if (visited.has(nid)) return;
        visited.add(nid);
        for (const e of compEdgesOf.get(nid) || []) compIds.add(e.source);
        for (const e of edges) {
          if (e.kind === "belongsTo" && e.target === nid) collect(e.source, visited);
        }
      };
      collect(selectedNodeId, new Set());
    } else {
      for (const e of compEdgesOf.get(selectedNodeId) || []) compIds.add(e.source);
    }

    const scripts = new Set<string>();
    const assets = new Set<string>();
    const comps: Array<{ id: string; label: string; typeOf: string; refs: string[]; isEngine: boolean }> = [];
    for (const cid of compIds) {
      const comp = nodeById.get(cid);
      if (!comp) continue;
      const isEngine = displayRoleForGraphNode(comp) === "engine";
      let typeOf = "";
      const refs: string[] = [];
      for (const e of edges) {
        if (e.source !== cid) continue;
        const tgt = nodeById.get(e.target);
        if (e.kind === "typeOf" && tgt?.kind === "script") { scripts.add(tgt.label); typeOf = tgt.label; }
        if (e.kind === "refs" && tgt?.kind === "asset") { assets.add(tgt.label); refs.push(tgt.label); }
        if (e.kind === "refs" && tgt) refs.push(tgt.label);
      }
      comps.push({ id: cid, label: comp.label, typeOf, refs, isEngine });
    }

    return { scripts: [...scripts], assets: [...assets], comps };
  }, [selectedNodeId, nodeById, edges, compEdgesOf]);

  // ── 脚本信息 ──
  const scriptInfo = useMemo(() => {
    if (!selectedNodeId || !isUserScriptLikeNode(selectedNode)) return null;
    const scriptFile = scriptAssetKey(selectedNode);
    const scriptBase = scriptFile.split(/[\\/]/).pop()?.replace(SCRIPT_FILE_RE, "") || selectedNode?.label || "";
    const relatedScriptIds = new Set<string>([selectedNodeId]);
    for (const node of nodes) {
      if (node.kind !== "script") continue;
      const nodeKey = scriptAssetKey(node);
      if (
        node.id === selectedNodeId
        || nodeKey === scriptFile
        || node.label === selectedNode?.label
        || (scriptBase && node.label === scriptBase)
      ) {
        relatedScriptIds.add(node.id);
      }
    }
    const methods = nodes.filter((n) => {
      if (n.kind !== "method") return false;
      if (n.id.includes(`${scriptFile}:`)) return true;
      if (scriptBase && n.id.includes(`${scriptBase}:`)) return true;
      return edges.some((e) => e.kind === "belongsTo" && e.source === n.id && relatedScriptIds.has(e.target));
    });
    const fallbackMethods = FALLBACK_SCRIPT_METHODS[selectedNode?.label || ""] || FALLBACK_SCRIPT_METHODS[scriptBase] || [];
    // 被哪些组件/节点使用（typeOf 入边）
    const users: string[] = [];
    for (const e of edges) {
      if (e.kind === "typeOf" && relatedScriptIds.has(e.target)) {
        const comp = nodeById.get(e.source);
        if (comp) {
          // 找到使用该组件的节点
          for (const he of edges) {
            if (he.kind === "hasComp" && he.source === e.source) {
              const owner = nodeById.get(he.target);
              users.push(owner?.label || he.target);
            }
          }
        }
      }
    }
    return {
      methods: methods.length > 0 ? methods.map((m) => methodText(m.label)) : fallbackMethods,
      users: uniqueStrings(users),
    };
  }, [selectedNodeId, selectedNode, nodes, edges, nodeById]);

  const demoSpritePreview = useMemo(() => {
    if (selectedKind !== "asset" || !selectedNode || isUserScriptLikeNode(selectedNode)) return null;
    return buildDemoSpritePreview(selectedNode.label || "asset");
  }, [selectedKind, selectedNode]);

  const detailBlocks = useMemo<DetailBlock[]>(() => {
    if (!selectedNodeId || !selectedNode) return [];

    const adjacentLabels = edges
      .filter((e) => e.source === selectedNodeId || e.target === selectedNodeId)
      .map((e) => {
        const otherId = e.source === selectedNodeId ? e.target : e.source;
        const other = nodeById.get(otherId);
        return other ? `${displayKindLabel(other.kind)} · ${other.label}` : otherId;
      });

    if (selectedKind === "asset") {
      const users = edges
        .filter((e) => e.kind === "refs" && e.target === selectedNodeId)
        .map((e) => nodeById.get(e.source)?.label || e.source);
      return [
        { title: demoSpritePreview?.title || "资产预览", items: demoSpritePreview?.meta || [] },
        { title: "被引用", items: uniqueStrings(users).slice(0, 4) },
      ].filter((block) => block.items.length > 0);
    }

    if (selectedKind === "method") {
      const owner = edges.find((e) => e.kind === "belongsTo" && e.source === selectedNodeId);
      const calls = edges
        .filter((e) => e.kind === "calls" && e.source === selectedNodeId)
        .map((e) => methodText(nodeById.get(e.target)?.label || e.target));
      const callers = edges
        .filter((e) => e.kind === "calls" && e.target === selectedNodeId)
        .map((e) => methodText(nodeById.get(e.source)?.label || e.source));
      return [
        { title: "所属脚本", items: owner ? [nodeById.get(owner.target)?.label || owner.target] : [] },
        { title: "调用", items: uniqueStrings(calls).slice(0, 4) },
        { title: "被调用", items: uniqueStrings(callers).slice(0, 4) },
      ].filter((block) => block.items.length > 0);
    }

    if (selectedKind === "script") {
      const fields = edges
        .filter((e) => e.kind === "defines" && e.source === selectedNodeId)
        .map((e) => nodeById.get(e.target)?.label || e.target);
      return [
        { title: "状态 / 事件", items: uniqueStrings(fields).slice(0, 3) },
      ].filter((block) => block.items.length > 0);
    }

    if (selectedKind === "component") {
      const rows = edges
        .filter((e) => e.source === selectedNodeId)
        .map((e) => {
          const target = nodeById.get(e.target);
          if (!target) return "";
          if (e.kind === "refs") return `引用 ${target.label}`;
          if (e.kind === "typeOf") return `脚本 ${target.label}`;
          return `${e.kind} ${target.label}`;
        });
      return [{ title: "组件关系", items: uniqueStrings(rows).slice(0, 5) }].filter((block) => block.items.length > 0);
    }

    if (selectedKind === "document" || selectedKind === "node") {
      const childLabels = (childrenOf.get(selectedNodeId) || [])
        .map((id) => nodeById.get(id))
        .filter(Boolean)
        .map((n) => `${displayKindLabel(n!.kind)} · ${n!.label}`);
      const relationItems = [
        deps.scripts.length ? `脚本 ${deps.scripts.slice(0, 3).join(", ")}` : "",
        deps.assets.length ? `资产 ${deps.assets.slice(0, 3).join(", ")}` : "",
        deps.comps.length ? `组件 ${deps.comps.slice(0, 3).map((c) => c.label).join(", ")}` : "",
      ];
      return [
        { title: "子节点", items: uniqueStrings(childLabels).slice(0, 5) },
        { title: "绑定关系", items: uniqueStrings(relationItems).slice(0, 4) },
      ].filter((block) => block.items.length > 0);
    }

    return [{ title: "星图关系", items: uniqueStrings(adjacentLabels).slice(0, 5) }]
      .filter((block) => block.items.length > 0);
  }, [selectedNodeId, selectedNode, selectedKind, edges, nodeById, childrenOf, deps, demoSpritePreview]);

  // ── 编译树 Cocos 属性 ──
  const cocoProps = useMemo(() => {
    if (!compiledNode) return [] as PropEntry[];
    const rows: PropEntry[] = [];
    if (compiledNode.active !== undefined) rows.push({ key: "active", value: compiledNode.active ? "✓" : "✗" });
    if (compiledNode.lpos) rows.push({ key: "position", value: `(${compiledNode.lpos.x}, ${compiledNode.lpos.y}, ${compiledNode.lpos.z})` });
    if (compiledNode.layer !== undefined) rows.push({ key: "layer", value: String(compiledNode.layer) });
    if (compiledNode.contentSize) rows.push({ key: "contentSize", value: `(${compiledNode.contentSize.width}, ${compiledNode.contentSize.height})` });
    return rows;
  }, [compiledNode]);

  // 展开面板时：自动展开根 + 第二层
  useEffect(() => {
    if (showTree && tree) {
      const ids = new Set<string>([tree.id]);
      for (const child of tree.children) {
        ids.add(child.id);
        for (const grandchild of child.children) ids.add(grandchild.id);
      }
      setExpandedIds(ids);
    }
  }, [showTree]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!selectedNodeId) return;
    if (isCompactPanelLayout()) {
      setShowTree(false);
      setDetailCollapsed(true);
    } else {
      setDetailCollapsed(false);
    }
  }, [selectedNodeId]);

  // ── 折叠 ──
  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openTreePanel = () => {
    setShowTree(true);
    if (isCompactPanelLayout()) setDetailCollapsed(true);
  };

  const openDetailPanel = () => {
    setDetailCollapsed(false);
    if (isCompactPanelLayout()) setShowTree(false);
  };

  const selectTreeNode = (id: string | null) => {
    selectNode(id);
    if (id) {
      if (isCompactPanelLayout()) {
        setShowTree(false);
        setDetailCollapsed(true);
      } else {
        setDetailCollapsed(false);
      }
    }
  };

  if (!selectedNodeId || !selectedNode) return null;

  const selectedMeta = selectedNode ? displayMetaForGraphNode(selectedNode) : entityDisplayMeta.node;
  const docName = (docRoot && nodeById.get(docRoot)?.label) || selectedNode.label || "星体";

  return (
    <>
      {/* ═══ 场景树折叠标签 ═══ */}
      {!showTree && (
        <button
          className={`scene-tree-tab glass-surface${detailCollapsed ? " scene-tree-tab--with-detail" : ""}`}
          onClick={openTreePanel}
          title="展开场景树"
        >
          <span className="scene-tree-tab__icon">✧</span>
          <span className="scene-tree-tab__label">{docName}</span>
          <span className="scene-tree-tab__arrow">▸</span>
        </button>
      )}

      {/* ═══ 场景树面板 ═══ */}
      {showTree && tree && (
        <div className="scene-tree-panel glass-surface">
          <div
            className="sto-header"
            role="button"
            tabIndex={0}
            title="收起场景树"
            onClick={() => setShowTree(false)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                setShowTree(false);
              }
            }}
          >
            <span className="sto-header__icon">✧</span>
            <span className="sto-header__name">{docName}</span>
            <button
              className="sto-header__close"
              onClick={(event) => {
                event.stopPropagation();
                setShowTree(false);
              }}
            >
              ✕
            </button>
          </div>
          <div className="sto-tree">
            <TreeNodeRow
              node={tree}
              depth={0}
              selectedNodeId={selectedNodeId}
              expandedIds={expandedIds}
              onToggle={toggleExpand}
              onSelect={selectTreeNode}
            />
          </div>
        </div>
      )}

      {detailCollapsed && (
        <button
          className={`scene-detail-tab glass-surface${showTree ? " scene-detail-tab--tree-open" : ""}`}
          onClick={openDetailPanel}
          title="展开详情"
        >
          <span className="scene-detail-tab__icon" style={{ color: selectedMeta.accent }}>{selectedMeta.icon || NODE_ICON[selectedNode?.kind || ""] || "●"}</span>
          <span className="scene-detail-tab__label">{selectedNode?.label || "详情"}</span>
          <span className="scene-detail-tab__arrow">▸</span>
        </button>
      )}

      {/* ═══ 右侧：信息 ═══ */}
      {!detailCollapsed && (
      <div className={`scene-detail-panel deep-space-dossier glass-surface${!showTree ? " scene-detail-panel--wide" : ""}`}>
        {/* ── 节点名 + 路径 ── */}
        <div
          className="sdp-header"
          role="button"
          tabIndex={0}
          title="收起详情"
          onClick={() => setDetailCollapsed(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setDetailCollapsed(true);
            }
          }}
        >
          <span className="sdp-header__icon" style={{ color: selectedMeta.accent }}>{selectedMeta.icon || NODE_ICON[selectedNode?.kind || ""] || "●"}</span>
          <div className="sdp-header__info">
            <span className="sdp-header__label">{selectedNode?.label || "Node"}</span>
            {selectedNode?.path && (
              <span className="sdp-header__path">{selectedNode.path}</span>
            )}
          </div>
          <span className="sdp-header__kind">{selectedNode ? displayKindLabel(selectedNode.kind) : ""}</span>
        </div>

        {/* ── 属性区 ── */}
        <div className="sdp-props">
          {/* 资产预览 */}
          {assetPreviewUrl && (
            <div className="sdp-preview">
              <img
                src={assetPreviewUrl}
                alt={nodeById.get(selectedNodeId)?.label || "asset"}
                className="sdp-preview__img"
              />
            </div>
          )}

          {!assetPreviewUrl && demoSpritePreview && (
            <div className="landing-sprite-preview" aria-label={demoSpritePreview.title}>
              <div className="landing-sprite-preview__stage">
                <span className="landing-sprite-preview__pixel landing-sprite-preview__pixel--a" />
                <span className="landing-sprite-preview__pixel landing-sprite-preview__pixel--b" />
                <span className="landing-sprite-preview__pixel landing-sprite-preview__pixel--c" />
                <span className="landing-sprite-preview__glow" />
              </div>
            </div>
          )}

          {/* 脚本：方法 + 被使用 */}
          {scriptInfo && (
            <>
              <div className="sto-props__section">
                <div className="sto-section__title">
                  方法 <span className="sto-section__count">{scriptInfo.methods.length}</span>
                </div>
                {cappedItems(scriptInfo.methods, 7).map((m, i) => (
                  <div key={i} className="sto-props__row">
                    <span className="sto-props__row-key">{m}</span>
                  </div>
                ))}
              </div>
              {scriptInfo.users.length > 0 && (
                <div className="sto-props__section">
                  <div className="sto-section__title">
                    被使用 <span className="sto-section__count">{scriptInfo.users.length}</span>
                  </div>
                  {scriptInfo.users.map((u, i) => (
                    <div key={i} className="sto-props__row">
                      <span className="sto-props__row-key">{u}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {detailBlocks.map((block) => (
            <div key={block.title} className="sto-props__section landing-detail-block">
              <div className="sto-section__title">
                {block.title} <span className="sto-section__count">{block.items.length}</span>
              </div>
              {cappedItems(block.items, 4).map((item, i) => (
                <div key={`${block.title}-${i}`} className="sto-props__row landing-detail-row">
                  <span className="sto-props__row-key">{item}</span>
                </div>
              ))}
            </div>
          ))}

          {/* 脚本依赖 */}
          {deps.scripts.length > 0 && (
            <div className="sto-props__section">
              <div className="sto-section__title">脚本</div>
              {deps.scripts.map((s, i) => (
                <button key={i} className="sto-props__row sto-props__row--clickable" onClick={() => {
                  const sn = nodes.find(n => n.kind === "script" && n.label === s);
                  if (sn) selectNode(sn.id);
                }}>
                  <span className="sto-badge sto-badge--script">脚本</span>
                  <span className="sto-props__row-key">{s}</span>
                </button>
              ))}
            </div>
          )}

          {/* 资产依赖 */}
          {deps.assets.length > 0 && (
            <div className="sto-props__section">
              <div className="sto-section__title">资产</div>
              {deps.assets.map((a, i) => (
                <button key={i} className="sto-props__row sto-props__row--clickable" onClick={() => {
                  const an = nodes.find(n => n.kind === "asset" && n.label === a);
                  if (an) selectNode(an.id);
                }}>
                  <span className="sto-badge sto-badge--asset">资产</span>
                  <span className="sto-props__row-key">{a}</span>
                </button>
              ))}
            </div>
          )}

          {/* 组件 */}
          {deps.comps.length > 0 && (
            <div className="sto-props__section">
              <div className="sto-section__title">
                组件 <span className="sto-section__count">{deps.comps.length}</span>
              </div>
              {deps.comps.map((c) => (
                <button key={c.id} className="sto-props__row sto-props__row--clickable" onClick={() => selectNode(c.id)}>
                  <span className={`sto-badge${c.isEngine ? " sto-badge--engine" : " sto-badge--script"}`}>
                    {c.isEngine ? entityDisplayMeta.engine.label : entityDisplayMeta.script.label}
                  </span>
                  <span className="sto-props__row-key">{c.label}</span>
                  {c.typeOf && (
                    <span className="sto-props__row-hint">⌁ {c.typeOf}</span>
                  )}
                  {c.refs.length > 0 && (
                    <span className="sto-props__row-hint">↦ {c.refs.slice(0, 3).join(", ")}</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Cocos 属性值 */}
          {cocoProps.length > 0 && (
            <div className="sto-props__section">
              <div className="sto-section__title">属性</div>
              <div className="sto-props__table">
                {cocoProps.map((p, i) => (
                  <div key={i} className="sto-props__row">
                    <span className="sto-props__row-key">{p.key}</span>
                    <span className="sto-props__row-val">{p.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {deps.scripts.length === 0 && deps.assets.length === 0 && deps.comps.length === 0 && cocoProps.length === 0 && detailBlocks.length === 0 && !scriptInfo && !demoSpritePreview && (
            <div className="sto-anchor-empty" aria-label="布局锚点">
              <span className="sto-anchor-empty__sigil" aria-hidden="true" />
              <span className="sto-anchor-empty__copy">
                <b>布局锚点</b>
                <i>等待关联证据写入</i>
              </span>
            </div>
          )}
        </div>
      </div>
      )}
    </>
  );
}

// ═══════════════════════ 树节点 ═══════════════════════

function TreeNodeRow({
  node,
  depth,
  selectedNodeId,
  expandedIds,
  onToggle,
  onSelect,
}: {
  node: TreeNode;
  depth: number;
  selectedNodeId: string | null;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
  onSelect: (id: string | null) => void;
}) {
  const isSelected = node.id === selectedNodeId;
  const isRoot = depth === 0;
  const hasChildren = node.children.length > 0;
  const isExpanded = isRoot || expandedIds.has(node.id);
  const indent = depth * 14;

  return (
    <div className="sto-tree-node">
      <div
        className={`sto-tree-node__row${isSelected ? " sto-tree-node__row--selected" : ""}`}
      >
        {/* 箭头：根节点始终展开无箭头，非根节点可折叠 */}
        {isRoot ? (
          <span className="sto-tree-node__arrow sto-tree-node__arrow--empty" />
        ) : hasChildren ? (
          <span
            className="sto-tree-node__arrow"
            onClick={(e) => {
              e.stopPropagation();
              onToggle(node.id);
            }}
          >
            {isExpanded ? "▾" : "▸"}
          </span>
        ) : (
          <span className="sto-tree-node__arrow sto-tree-node__arrow--empty" />
        )}
        {/* 标签：点击选中节点 */}
        <button
          className="sto-tree-node__label-btn"
          style={{ paddingLeft: 0 }}
          onClick={() => onSelect(node.id)}
        >
          <span className="sto-tree-node__icon">
            {node.kind === "document" ? "✧" : "✦"}
          </span>
          <span className="sto-tree-node__label">{node.label}</span>
        </button>
      </div>

      {isExpanded &&
        node.children.map((child) => (
          <TreeNodeRow
            key={child.id}
            node={child}
            depth={depth + 1}
            selectedNodeId={selectedNodeId}
            expandedIds={expandedIds}
            onToggle={onToggle}
            onSelect={onSelect}
          />
        ))}
    </div>
  );
}
