// ============================================================
// DslStream — 底部居中入口 → 命令 / 记录 / 用量
// ============================================================

import { useEffect, useState, useRef, useCallback } from "react";
import { useEventStore, type ExecutionEvent } from "../stores/eventStore";
import { useGraphStore } from "../stores/graphStore";
import { useSessionStore } from "../stores/sessionStore";
import { useTokenStore } from "../stores/tokenStore";
import { panToNode } from "../renderer/PixiGraphEngine";
import PanelCloseButton from "./PanelCloseButton";

type Tab = "commands" | "history" | "usage";

interface DslEntry { seq: number; text: string; detail?: string; nodeId?: string; interactive?: boolean; }
interface HistoryEntry { seq: number; text: string; detail?: string; time: string; }
interface TokenEntry { label: string; value: string | number; }
interface DemoUsage {
  input: number;
  output: number;
  cacheHit: number;
  cacheMiss: number;
}
interface DemoPrompt { text: string; intent: string; steps: readonly string[]; usage: DemoUsage; }

const MAX_ENTRIES = 100;

const TAB_LABELS: Record<Tab, string> = { commands: "执行", history: "回声", usage: "星历" };
const DEMO_PROMPTS: readonly DemoPrompt[] = [
  {
    text: "把 Cocos 主角受击反馈做完整：扣血、击退、无敌帧和血条同步。",
    intent: "角色受击工作流",
    steps: [
      "LLM 拆解任务中 · 受击状态、碰撞来源、动画反馈、血量同步",
      "graph.locate scene/main.scene --scope Player,Enemy,HUD",
      "graph.trace Player --include Collider,RigidBody,Animation",
      "graph.trace Enemy --include damage-source,contact-event",
      "script.scan PlayerController --methods onHit,takeDamage,update",
      "script.scan HealthBar --bindings ProgressBar,Label",
      "impact.scan --split scene,prefab,script,asset",
      "write.plan HitState --with hp,invincible,knockback,flash",
      "write.params resolve --target Player --props Collider,Sprite,Animation",
      "editor.apply patch-script PlayerController --state hit-lock",
      "editor.apply patch-script EnemyContact --emit damage-event",
      "editor.apply bind-node HUD/HealthBar --sync hp-ratio",
      "graph.sync --diff --highlight Player,HUD,Enemy",
      "verify.run preview --case player-hit-feedback",
    ],
    usage: { input: 34720, output: 1460, cacheHit: 32984, cacheMiss: 1736 },
  },
  {
    text: "给 Cocos 关卡结算加三星评分、金币奖励、重玩和下一关跳转流程。",
    intent: "关卡结算工作流",
    steps: [
      "LLM 拆解任务中 · 结算条件、星级规则、奖励结算、场景跳转",
      "graph.locate scene/level.scene --scope GameManager,Canvas,ResultPanel",
      "graph.trace GameManager --include score,time,level-state",
      "graph.trace ResultPanel --include Button,Label,Sprite",
      "script.scan LevelManager --methods finishLevel,restart,nextLevel",
      "script.scan RewardService --fields coin,star,bestScore",
      "asset.scan ui/result --include star-icon,coin-icon,button-sprite",
      "impact.scan --split scene,prefab,script,asset",
      "write.plan ResultPanel --with StarGroup,CoinLabel,Retry,Next",
      "write.params resolve --target Canvas/ResultPanel --props active,zIndex",
      "editor.apply create-nodes --under Canvas/ResultPanel",
      "editor.apply bind-components --Button,Label,Sprite",
      "editor.apply patch-script LevelManager --settlement-flow",
      "editor.apply patch-script RewardService --coin-star-rules",
      "graph.sync --diff --highlight ResultPanel,LevelManager,RewardService",
      "verify.run preview --case level-clear-settlement",
    ],
    usage: { input: 39600, output: 1680, cacheHit: 37620, cacheMiss: 1980 },
  },
] as const;

function readableValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function firstValue(source: Record<string, unknown> | null, keys: string[], fallback = ""): string {
  if (!source) return fallback;
  for (const key of keys) {
    const value = readableValue(source[key]);
    if (value) return value;
  }
  return fallback;
}

function statusText(ev: ExecutionEvent): string {
  if (!ev.result) return "等待";
  if (ev.result.ok) return "成功";
  return ev.result.error ? `失败：${ev.result.error}` : "失败";
}

function resultData(ev: ExecutionEvent): Record<string, unknown> | null {
  return ev.result?.data && typeof ev.result.data === "object"
    ? ev.result.data as Record<string, unknown>
    : null;
}

function evidenceId(data: Record<string, unknown> | null, keys: string[]): string {
  const value = firstValue(data, keys);
  return value ? ` · ${value}` : "";
}

function stableJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function reportLines(report: Record<string, unknown> | undefined): string[] {
  if (!report) return [];
  const lines: string[] = [];
  if (typeof report.summary === "string" && report.summary.trim()) lines.push(report.summary.trim());
  if (Array.isArray(report.commandTrace)) {
    for (const raw of report.commandTrace) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const type = readableValue(item.type) || "command";
      const source = readableValue(item.source);
      const action = readableValue(item.action);
      const ok = item.ok === true ? "ok" : item.ok === false ? "failed" : "";
      const elapsed = typeof item.elapsedMs === "number" ? `${Math.round(item.elapsedMs)}ms` : "";
      const error = readableValue(item.error);
      const meta = [source, action, ok, elapsed].filter(Boolean).join(" · ");
      lines.push(`- ${type}${meta ? ` · ${meta}` : ""}${error ? ` · ${error}` : ""}`);
    }
  }
  if (Array.isArray(report.autoActions) && report.autoActions.length > 0) {
    lines.push(`auto: ${report.autoActions.map(String).join("; ")}`);
  }
  if (typeof report.diffCount === "number") lines.push(`diff: ${report.diffCount}`);
  if (typeof report.retrieveContext === "string" && report.retrieveContext.trim()) {
    lines.push(report.retrieveContext.trim());
  }
  return lines;
}

export default function DslStream() {
  const events = useEventStore((s) => s.events);
  const selectedNodeId = useGraphStore((s) => s.selectedNodeId);
  const selectNode = useGraphStore((s) => s.selectNode);
  const sessionStatus = useSessionStore((s) => s.sessionStatus);
  const operationDesc = useSessionStore((s) => s.operationDesc);
  const setSessionStatus = useSessionStore((s) => s.setSessionStatus);
  const setOperationDesc = useSessionStore((s) => s.setOperationDesc);
  const setLastUpdateTime = useSessionStore((s) => s.setLastUpdateTime);
  const promptTokens = useTokenStore((s) => s.promptTokens);
  const completionTokens = useTokenStore((s) => s.completionTokens);
  const cacheHitTokens = useTokenStore((s) => s.cacheHitTokens);
  const cacheMissTokens = useTokenStore((s) => s.cacheMissTokens);

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("commands");
  const [commands, setCommands] = useState<DslEntry[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [expandedCommands, setExpandedCommands] = useState<Set<number>>(() => new Set());
  const [expandedHistory, setExpandedHistory] = useState<Set<number>>(() => new Set());
  const [demoCommands, setDemoCommands] = useState<DslEntry[]>([]);
  const [activeDemoIndex, setActiveDemoIndex] = useState<number | null>(null);
  const [demoRunning, setDemoRunning] = useState(false);
  const [dismissedDemoPrompts, setDismissedDemoPrompts] = useState<Set<number>>(() => new Set());
  const seenCmd = useRef(new Set<number>());
  const seenHist = useRef(new Set<number>());
  const demoTimers = useRef<number[]>([]);
  const commandListRef = useRef<HTMLDivElement | null>(null);
  const historyEnabledRef = useRef(false);

  const extractText = useCallback((ev: ExecutionEvent): DslEntry | null => {
    if (!ev.command) return null;
    const cmd = ev.command;
    const type = cmd.type as string;
    if (!type) return null;
    const data = resultData(ev);
    const status = statusText(ev);
    const report = ev.executionReport as Record<string, unknown> | undefined;
    const detailParts = [
      stableJson({ command: cmd, result: ev.result }),
      ...reportLines(report),
    ].filter(Boolean);
    const detail = detailParts.join("\n\n");
    let text = "";
    let nodeId: string | undefined;
    if (ev.referencedNodeIds?.[0]) nodeId = ev.referencedNodeIds[0];

    if (type === "add" || type === "add-node") {
      const name = firstValue(cmd, ["name", "nodeName", "label", "uiKind"], "节点");
      const parent = firstValue(cmd, ["parent", "parentNode", "targetNode", "target", "under"], "当前打开场景");
      text = `> add ${name} -> ${parent} · ${status}${evidenceId(data, ["fileId", "nodeId"])}`;
    } else if (type === "add-comp") {
      const component = firstValue(cmd, ["component", "componentType"], "组件");
      const target = firstValue(cmd, ["targetNode", "target", "nodeId"], "目标节点");
      text = `> add-comp ${component} -> ${target} · ${status}${evidenceId(data, ["compFileId"])}`;
    } else if (type === "set") {
      const target = firstValue(cmd, ["targetNode", "target", "nodeId"], "目标");
      const prop = firstValue(cmd, ["prop", "property", "path", "key"], "属性");
      const value = firstValue(cmd, ["value"], "新值");
      text = `> set ${target}.${prop} = ${value} · ${status}`;
    } else if (type === "rename") {
      const target = firstValue(cmd, ["targetNode", "target", "nodeId"], "目标");
      const name = firstValue(cmd, ["name", "newName", "label"], "新名称");
      text = `> rename ${target} -> ${name} · ${status}`;
    } else if (type === "save") {
      const path = firstValue(data, ["path"], firstValue(cmd, ["path"], "当前场景"));
      text = `> save ${path} · ${status}`;
    } else if (type === "retrieve" || type === "open" || type === "compile") {
      const target = firstValue(cmd, ["target", "targetNode", "path", "id", "query"], "当前上下文");
      text = `> ${type} ${target} · ${status}`;
    } else {
      text = `> ${type} · ${status}`;
    }

    return { seq: ev.seq, text, detail, nodeId };
  }, []);

  // ── 监事件 ──
  useEffect(() => {
    for (const ev of events) {
      // 命令
      if (ev.kind === "command-executed" && !seenCmd.current.has(ev.seq)) {
        seenCmd.current.add(ev.seq);
        const entry = extractText(ev);
        if (!entry) continue;
        entry.interactive = true;
        setCommands((prev) => [...prev.slice(-(MAX_ENTRIES - 1)), entry]);
      }
      // 历史
      if ((ev.kind === "session-start" || ev.kind === "session-done" || ev.kind === "session-error") && !seenHist.current.has(ev.seq)) {
        seenHist.current.add(ev.seq);
        if (!historyEnabledRef.current) continue;
        const label = ev.kind === "session-start" ? "观测开始" : ev.kind === "session-error" ? "回声断裂" : "观测完成";
        const detail = [
          ev.message || ev.error || "",
          ...reportLines(ev.executionReport as Record<string, unknown> | undefined),
        ].filter(Boolean).join("\n\n");
        setHistory((prev) => [...prev.slice(-(MAX_ENTRIES - 1)), {
          seq: ev.seq,
          text: `${label} · R${ev.round}${ev.message ? ` · ${ev.message}` : ""}${ev.error ? ` · ${ev.error}` : ""}`,
          detail,
          time: ev.timestamp,
        }]);
      }
    }
  }, [events, extractText]);

  useEffect(() => () => {
    demoTimers.current.forEach(window.clearTimeout);
    demoTimers.current = [];
  }, []);

  // ── 点击跳转 ──
  const handleCmdClick = useCallback((entry: DslEntry) => {
    setExpandedCommands((prev) => {
      const next = new Set(prev);
      if (next.has(entry.seq)) next.delete(entry.seq);
      else next.add(entry.seq);
      return next;
    });
  }, []);

  const locateCmdNode = useCallback((entry: DslEntry) => {
    if (!entry.nodeId) return;
    selectNode(entry.nodeId);
    panToNode(entry.nodeId);
    setOpen(false);
  }, [selectNode]);

  const handleHistoryClick = useCallback((entry: HistoryEntry) => {
    setExpandedHistory((prev) => {
      const next = new Set(prev);
      if (next.has(entry.seq)) next.delete(entry.seq);
      else next.add(entry.seq);
      return next;
    });
  }, []);

  const runDemoPrompt = useCallback((prompt: DemoPrompt, index: number) => {
    demoTimers.current.forEach(window.clearTimeout);
    demoTimers.current = [];
    setOpen(true);
    setTab("commands");
    setActiveDemoIndex(index);
    setDemoRunning(true);
    historyEnabledRef.current = true;
    setDemoCommands([]);
    demoTimers.current.push(window.setTimeout(() => {
      setDismissedDemoPrompts((prev) => new Set(prev).add(index));
    }, 220));
    setHistory([{
      seq: 8999 + index * 100,
      text: `观测开始 · ${prompt.intent}`,
      detail: prompt.text,
      time: new Date().toISOString(),
    }]);
    setSessionStatus("running");
    setOperationDesc(prompt.intent);
    setLastUpdateTime(Date.now());

    const baseSeq = 9000 + index * 100;
    prompt.steps.forEach((step, stepIndex) => {
      demoTimers.current.push(window.setTimeout(() => {
        setDemoCommands((prev) => [
          ...prev,
          {
            seq: baseSeq + stepIndex,
            text: step,
            interactive: false,
          },
        ]);
        setOperationDesc(step.replace(/^>\\s*/, ""));
        setLastUpdateTime(Date.now());
      }, 260 + stepIndex * 430));
    });

    demoTimers.current.push(window.setTimeout(() => {
      setDemoRunning(false);
      setSessionStatus("completed");
      setOperationDesc("演示执行完成");
      setLastUpdateTime(Date.now());
      setHistory((prev) => [...prev.slice(-(MAX_ENTRIES - 1)), {
        seq: baseSeq + prompt.steps.length,
        text: `观测完成 · ${prompt.intent}`,
        detail: `完成 ${prompt.steps.length} 个 Cocos 执行步骤。`,
        time: new Date().toISOString(),
      }]);
    }, 260 + prompt.steps.length * 430 + 360));
  }, [setLastUpdateTime, setOperationDesc, setSessionStatus]);

  // ── 用量数据 ──
  const activeDemo = activeDemoIndex === null ? null : DEMO_PROMPTS[activeDemoIndex] || null;
  const displayUsage = activeDemo?.usage || {
    input: promptTokens,
    output: completionTokens,
    cacheHit: cacheHitTokens,
    cacheMiss: cacheMissTokens,
  };
  const hitRateBase = displayUsage.cacheHit + displayUsage.cacheMiss;
  const cacheHitRate = hitRateBase > 0 ? `${((displayUsage.cacheHit / hitRateBase) * 100).toFixed(1)}%` : "0%";
  const demoStepCount = activeDemo?.steps.length || 0;
  const avgMissPerStep = demoStepCount > 0 ? Math.round(displayUsage.cacheMiss / demoStepCount) : 0;
  const usageItems: TokenEntry[] = [
    { label: "步骤", value: demoStepCount > 0 ? demoStepCount : "—" },
    { label: "输入", value: displayUsage.input.toLocaleString() },
    { label: "输出", value: displayUsage.output.toLocaleString() },
    { label: "缓存命中", value: displayUsage.cacheHit.toLocaleString() },
    { label: "缓存未命中", value: displayUsage.cacheMiss.toLocaleString() },
    { label: "平均未命中/步", value: avgMissPerStep > 0 ? avgMissPerStep : "—" },
    { label: "命中率", value: cacheHitRate },
    { label: "状态", value: sessionStatus || "空闲" },
    { label: "当前", value: activeDemo?.intent || operationDesc || "—" },
  ];
  const commandRows = [...demoCommands, ...commands];

  useEffect(() => {
    if (!open || tab !== "commands") return;
    const list = commandListRef.current;
    if (!list) return;
    const frame = window.requestAnimationFrame(() => {
      list.scrollTo({ top: list.scrollHeight, behavior: demoRunning ? "smooth" : "auto" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [commandRows.length, demoRunning, open, tab]);

  return (
    <>
      {!selectedNodeId && dismissedDemoPrompts.size < DEMO_PROMPTS.length && (
        <div className={`demo-prompts${open ? " demo-prompts--panel-open" : ""}`} aria-label="Comdr prompt demos">
          {DEMO_PROMPTS.map((prompt, index) => dismissedDemoPrompts.has(index) ? null : (
            <button
              key={prompt.text}
              className={`demo-prompt demo-prompt--${index + 1}${activeDemoIndex === index ? " demo-prompt--active" : ""}`}
              onClick={() => runDemoPrompt(prompt, index)}
            >
              <span>{prompt.intent}</span>
              <strong>{prompt.text}</strong>
            </button>
          ))}
        </div>
      )}

      {/* ── 入口按钮 ── */}
      <button
        className={`dsl-entry${open ? " dsl-entry--open" : ""}${demoRunning ? " dsl-entry--running" : ""}`}
        onClick={() => setOpen(!open)}
      >
        <span className="dsl-entry__brand">✦</span>
        <span className="dsl-entry__word">Comdr</span>
        <span className="dsl-entry__arrow">{open ? "▾" : "▸"}</span>
      </button>

      {/* ── 背景遮罩（点空白关闭） ── */}
      {open && <div className="dsl-backdrop" onClick={() => setOpen(false)} />}

      {/* ── 面板 ── */}
      {open && (
        <div className="dsl-panel dsl-panel--echo">
          <PanelCloseButton onClick={() => setOpen(false)} />
          {/* 标签栏 */}
          <div className="dsl-panel__tabs">
            {(Object.keys(TAB_LABELS) as Tab[]).map((t) => (
              <button
                key={t}
                className={`dsl-panel__tab${tab === t ? " dsl-panel__tab--active" : ""}`}
                onClick={() => setTab(t)}
              >
                {TAB_LABELS[t]}
              </button>
            ))}
          </div>

          {/* 内容 */}
          <div className="dsl-panel__body">
            {tab === "commands" && (
              <div className="dsl-panel__list" ref={commandListRef}>
                {commandRows.length === 0 ? (
                  <div className="dsl-panel__empty dsl-panel__empty--signal" aria-label="等待执行">
                    <span className="dsl-panel__empty-sigil" aria-hidden="true" />
                    <span className="dsl-panel__empty-copy">
                      <b>待机</b>
                      <i>选择一个 Cocos 工作流</i>
                    </span>
                  </div>
                ) : (
                  commandRows.map((c) => {
                    const expanded = c.interactive && expandedCommands.has(c.seq);
                    return (
                    <div
                      key={c.seq}
                      className={`dsl-panel__row${c.interactive ? " dsl-panel__row--expandable" : " dsl-panel__row--static"}${expanded ? " dsl-panel__row--expanded" : ""}`}
                      onClick={c.interactive ? () => handleCmdClick(c) : undefined}
                      title={c.interactive ? c.detail || c.text : undefined}
                    >
                      <span className="dsl-panel__row-text">{expanded && c.detail ? c.detail : c.text}</span>
                      {c.nodeId && (
                        <button
                          className="dsl-panel__row-action"
                          onClick={(event) => {
                            event.stopPropagation();
                            locateCmdNode(c);
                          }}
                        >
                          定位
                        </button>
                      )}
                    </div>
                  );})
                )}
              </div>
            )}

            {tab === "history" && (
              <div className="dsl-panel__list">
                {history.length === 0 ? (
                  <div className="dsl-panel__empty dsl-panel__empty--signal" aria-label="没有回声记录">
                    <span className="dsl-panel__empty-sigil" aria-hidden="true" />
                    <span className="dsl-panel__empty-copy">
                      <b>无回声</b>
                      <i>执行后生成复核轨迹</i>
                    </span>
                  </div>
                ) : (
                  history.map((h) => (
                    <div
                      key={h.seq}
                      className={`dsl-panel__row dsl-panel__row--expandable${expandedHistory.has(h.seq) ? " dsl-panel__row--expanded" : ""}`}
                      onClick={() => handleHistoryClick(h)}
                      title={h.detail || h.text}
                    >
                      <span className="dsl-panel__row-text">{expandedHistory.has(h.seq) && h.detail ? h.detail : h.text}</span>
                      <span className="dsl-panel__row-meta">{new Date(h.time).toLocaleTimeString()}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === "usage" && (
              <div className="dsl-panel__list">
                {usageItems.map((u, i) => (
                  <div key={i} className="dsl-panel__row">
                    <span className="dsl-panel__row-key">{u.label}</span>
                    <span className="dsl-panel__row-val">{u.value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
