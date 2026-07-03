/**
 * Web Worker — runs d3-force simulation off the main thread.
 *
 * Protocol:
 *   Main → Worker: { type: "build", nodes, edges, width, height, hiddenKindIds }
 *   Main → Worker: { type: "stop" }
 *   Main → Worker: { type: "recenter", width, height }
 *   Worker → Main: { type: "positions", data: Float32Array }  (Transferable)
 *   Worker → Main: { type: "stable" }
 *   Worker → Main: { type: "error", message: string }
 *
 * Simulation runs synchronously to convergence — no setInterval,
 * no browser throttling. Intermediate positions are posted every
 * N ticks so the main thread can animate the settling.
 */
import { forceCenter } from "d3-force";
import { buildSimulation, type SimNode } from "./build-simulation";

const CONVERGE_ALPHA = 0.005;
const MAX_TICKS = 120;
/** Post intermediate positions every N ticks for visual feedback. */
const POSITIONS_EVERY = 10;

let simNodes: SimNode[] = [];
let sim: ReturnType<typeof buildSimulation>["sim"] | null = null;
let running = false;

function postPositions(): void {
  const buf = new Float32Array(simNodes.length * 2);
  for (let i = 0; i < simNodes.length; i++) {
    buf[i * 2] = simNodes[i].x ?? 0;
    buf[i * 2 + 1] = simNodes[i].y ?? 0;
  }
  (self as any).postMessage({ type: "positions", data: buf }, [buf.buffer]);
}

function runToConvergence(): void {
  if (!sim) return;
  running = true;

  // 初始布局快照
  postPositions();

  let ticks = 0;
  while (running && sim && sim.alpha() > CONVERGE_ALPHA && ticks < MAX_TICKS) {
    sim.tick();
    ticks++;
    if (ticks % POSITIONS_EVERY === 0) {
      postPositions();
    }
  }

  if (running) {
    // 最终位置
    if (ticks % POSITIONS_EVERY !== 0) {
      postPositions();
    }
    (self as any).postMessage({ type: "stable" });
  }
  running = false;
}

function stopSim(): void {
  running = false;
  if (sim) { sim.stop(); sim = null; }
  simNodes = [];
}

self.onmessage = (e: MessageEvent) => {
  const msg = e.data;
  try {
    switch (msg.type) {
      case "build": {
        stopSim();
        const { nodes, edges, width, height, hiddenKindIds } = msg;
        const hs = new Set<string>(hiddenKindIds ?? []);
        const result = buildSimulation(nodes, edges, [], 0, width, height, hs);
        simNodes = result.simNodes;
        sim = result.sim;
        runToConvergence();
        break;
      }
      case "stop": {
        stopSim();
        break;
      }
      case "recenter": {
        if (sim) {
          sim.force("center", forceCenter(msg.width / 2, msg.height / 2).strength(0.03));
        }
        break;
      }
      default:
        break;
    }
  } catch (err: any) {
    (self as any).postMessage({ type: "error", message: err?.message ?? String(err) });
  }
};
