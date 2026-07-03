/**
 * useFileWatcher — thin hook that bridges platform events → stores.
 *
 * Responsibilities:
 * 1. Get the platform bridge
 * 2. Listen for "execution-event" and route through eventRouter
 * 3. Manage the hypergraph batcher lifecycle
 * 4. Pull snapshot on startup
 *
 * All event→store mapping logic lives in ../services/event-router (pure function).
 * All batch-loading logic lives in ../services/hypergraph-loader.
 */

import { useEffect, useRef } from "react";
import { getBridge, type IViewBridge } from "../bridge";
import { routeEvent } from "../services/event-router";
import { hypergraphToGraphModel } from "../services/hypergraph-loader";
import { useEventStore, type ExecutionEvent, type HypergraphEventData } from "../stores/eventStore";
import { useSessionStore } from "../stores/sessionStore";
import { useTokenStore } from "../stores/tokenStore";
import { useGraphStore } from "../stores/graphStore";
import { useDocumentStore } from "../stores/documentStore";

function normalizeProjectPath(value: string): string {
  return value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

export function useFileWatcher(enabled = true, projectPath = "") {
  const destroyed = useRef(false);
  const unlistenRef = useRef<(() => void) | undefined>();

  useEffect(() => {
    if (!enabled) return;

    // Reset on remount — cleanup sets this to true, must flip back
    destroyed.current = false;

    let bridge: IViewBridge | null = null;

    async function setup() {
      bridge = getBridge();

      const applyEvent = (event: ExecutionEvent) => {
        if (destroyed.current) return;
        const eventProjectPath = event.hypergraph?.projectPath;
        if (
          event.kind === "hypergraph-sync" &&
          projectPath &&
          eventProjectPath &&
          normalizeProjectPath(eventProjectPath) !== normalizeProjectPath(projectPath)
        ) {
          console.log(`[view] Skip hypergraph from inactive workspace: ${eventProjectPath}`);
          return;
        }

        // 1. Always append to event log
        useEventStore.getState().appendEvent(event);

        // 2. Bump last update time
        useSessionStore.getState().setLastUpdateTime(Date.now());

        // 3. Route event → structured updates (pure function)
        const updates = routeEvent(event);

        // 4. Apply session updates
        if (updates.session) {
          const sess = useSessionStore.getState();
          // 新 session 必须先切——后续状态才能写到正确的 slot
          if (updates.session._sessionStarted) sess.startSession(event.seq);
          if (updates.session.sessionStatus !== undefined) sess.setSessionStatus(updates.session.sessionStatus);
          if (updates.session.activeRound !== undefined) sess.setActiveRound(updates.session.activeRound);
          if (updates.session.currentInput !== undefined) sess.setCurrentInput(updates.session.currentInput);
          if (updates.session.operationDesc !== undefined) sess.setOperationDesc(updates.session.operationDesc);
          if (updates.session.hasRecentError !== undefined) sess.setHasRecentError(updates.session.hasRecentError);
        }

        // 5. Apply token updates
        if (updates.token) {
          useTokenStore.getState().update(updates.token);
        }

        // 6. Apply graph updates
        if (updates.graph) {
          if (updates.graph.referencedNodeIds) {
            useGraphStore.getState().setReferencedNodeIds(updates.graph.referencedNodeIds);
          }
          if ("viewFocus" in updates.graph) {
            const focusId = updates.graph.viewFocus?.focusNodeIds?.[0];
            if (focusId) useGraphStore.getState().materializeNode(focusId);
            useGraphStore.getState().setViewFocus(updates.graph.viewFocus ?? null);
          }
          if (updates.graph.pulseNodeIds) {
            useGraphStore.getState().setPulseNodeIds(updates.graph.pulseNodeIds);
            // 3 秒后清除脉冲
            setTimeout(() => {
              if (!destroyed.current) useGraphStore.getState().setPulseNodeIds([]);
            }, 3000);
          }
          if (updates.graph.hypergraph) {
            const hg = updates.graph.hypergraph;
            const graphProjectPath = hg.projectPath || projectPath;
            const fullGraph = hypergraphToGraphModel(hg);
            useGraphStore.getState().setLoading(true);
            useGraphStore.getState().setSnapshotProjectPath(graphProjectPath);
            useGraphStore.getState().setTotals(fullGraph.nodeCount, fullGraph.edgeCount);
            useGraphStore.getState().setFullGraph(fullGraph.nodes, fullGraph.edges);
            useGraphStore.getState().applyInitialProjection();
            useGraphStore.getState().setLoading(false);
            useGraphStore.getState().recomputeSelection();
          }
        }

        // 7. Apply document updates (doc-tree / doc-diff / doc-retrieve)
        if (updates.document) {
          const doc = useDocumentStore.getState();
          switch (updates.document.action) {
            case 'setDocTree':
              doc.setDocTree({
                docId: updates.document.data.docId,
                docKind: updates.document.data.docKind,
                docPath: updates.document.data.docPath,
                tree: updates.document.data.tree,
                nodeCount: updates.document.data.nodeCount,
                isSwitch: updates.document.data.isSwitch,
              });
              break;
            case 'appendDiffBatch':
              doc.appendDiffBatch({
                docId: updates.document.data.docId,
                round: updates.document.data.round,
                entries: updates.document.data.entries,
              });
              break;
            case 'appendRetrieve':
              doc.appendRetrieve(updates.document.text);
              break;
          }
        }
      };

      // ── Event listener ──
      try {
        const ret = await bridge.listen("execution-event", (event) => {
          applyEvent(event);
        });

        // 监听注册完成前组件已卸载 → 立即注销，防止泄漏
        if (destroyed.current) { ret(); return; }
        unlistenRef.current = ret;
      } catch (e) {
        console.log("[view] Failed to register event listener:", e);
      }

      // ── Pull snapshot on startup ──
      try {
        const graphState = useGraphStore.getState();
        const alreadyLoaded = graphState.totalNodeCount > 0
          && projectPath
          && normalizeProjectPath(graphState.snapshotProjectPath) === normalizeProjectPath(projectPath);
        if (alreadyLoaded) {
          console.log("[view] Hypergraph already loaded via event, skipping snapshot pull");
        } else {
          const activeProjectPath = await bridge.invoke<string>("get_project_path").catch(() => "");
          if (projectPath && activeProjectPath && normalizeProjectPath(activeProjectPath) !== normalizeProjectPath(projectPath)) return;
          const snapshot = await bridge.invoke<HypergraphEventData>("get_hypergraph_snapshot");

          if (snapshot && snapshot.nodeCount > 0 && !destroyed.current) {
            console.log(`[view] Pulled snapshot: ${snapshot.nodeCount} nodes, ${snapshot.edgeCount} edges`);
            applyEvent({
              schema: "Comdr.execution-event.v1",
              seq: 0,
              kind: "hypergraph-sync",
              round: 0,
              timestamp: new Date().toISOString(),
              hypergraph: snapshot,
            });
          }
        }
      } catch {
        console.log("[view] No hypergraph snapshot available yet");
      }

      // ── Pull project path ──
      try {
        const p = await bridge.invoke<string>("get_project_path");
        if (p && !destroyed.current) {
          useSessionStore.getState().setProjectPath(p);
        }
      } catch { /* not available yet */ }
    }

    setup();

    return () => {
      unlistenRef.current?.();
      unlistenRef.current = undefined;
      destroyed.current = true;
      // Bridge is a singleton — don't destroy it here (other components may use it)
    };
  }, [enabled, projectPath]);
}
