/**
 * StarfieldBackground — 五层深空 + 银河动画 + 事件驱动特效
 *
 * 流星：同方向（右上→左下），带拖尾碎片。流星雨时从辐射点发出。
 * 星爆：hypergraph-sync 时触发
 * 流星雨：session-done 时触发
 * 极光：session-error 时触发
 * 星河：极慢正弦波动，不是静态密度场
 */
import { useEffect, useRef } from "react";
import { getRenderQuality, type RenderQuality } from "../lib/render-quality";
import { useEventStore } from "../stores/eventStore";

// ── Layer config ──
interface Layer {
  count: number; minR: number; maxR: number;
  speed: number; parallax: number; twinkleRange: [number, number];
  useGalacticDensity: boolean;
  colorTemp: "cool" | "mixed" | "warm" | "nebula";
}
const LAYERS: Layer[] = [
  { count: 360, minR: 0.08, maxR: 0.26, speed: 0.30, parallax: 0,     twinkleRange: [0, 0],     useGalacticDensity: false, colorTemp: "cool" },
  { count: 210, minR: 0.24, maxR: 0.62, speed: 0.7,  parallax: 0.001, twinkleRange: [0.18, 0.55],useGalacticDensity: false, colorTemp: "cool" },
  { count: 130, minR: 0.52, maxR: 1.35, speed: 1.6,  parallax: 0.004, twinkleRange: [0.35, 1.1],useGalacticDensity: true,  colorTemp: "mixed" },
  { count: 46,  minR: 1.25, maxR: 2.8,  speed: 2.6,  parallax: 0.010, twinkleRange: [0.55, 1.8],useGalacticDensity: true,  colorTemp: "warm" },
  { count: 34,  minR: 2.4,  maxR: 6.2,  speed: 3.4,  parallax: 0.018, twinkleRange: [0.08, 0.35],useGalacticDensity: false, colorTemp: "nebula" },
];

function layersForQuality(quality: RenderQuality): Layer[] {
  if (quality !== "standard") return LAYERS;
  return LAYERS.map((layer, index) => ({
    ...layer,
    count: Math.max(8, Math.round(layer.count * (index < 2 ? 0.38 : 0.28))),
    speed: layer.speed * 0.55,
    parallax: layer.parallax * 0.45,
    twinkleRange: [layer.twinkleRange[0] * 0.5, layer.twinkleRange[1] * 0.5],
  }));
}

interface StarData {
  x: number; y: number; r: number; alpha: number;
  h: number; s: number; l: number;
  vx: number; vy: number;
  twinklePhase: number; twinkleSpeed: number;
  densityBias: number;
  hasFlare: boolean;
}

// ── Default meteor direction: top-right → bottom-left (Perseid-like)
const METEOR_DIR = { vx: -350, vy: 180, spread: 60 };

interface TrailParticle {
  x: number; y: number; vx: number; vy: number;
  life: number; maxLife: number; alpha: number; size: number;
}

interface Shooter {
  x: number; y: number; vx: number; vy: number;
  life: number; duration: number; alpha: number;
  trailParts: TrailParticle[];
}

interface AuroraState {
  active: boolean; startTime: number; duration: number;
  hueBase: number; width: number; arcHeight: number; alpha: number;
}

interface StarfieldBackgroundProps {
  variant?: "brand" | "app";
}

export default function StarfieldBackground({ variant = "brand" }: StarfieldBackgroundProps) {
  const renderQuality = getRenderQuality();
  const isStandardQuality = renderQuality === "standard";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const starsRef = useRef<StarData[][]>([]);
  const shootersRef = useRef<Shooter[]>([]);
  const mouseRef = useRef({ x: 0.5, y: 0.5 });
  const timeRef = useRef(0);
  const rafRef = useRef(0);
  const auroraRef = useRef<AuroraState>({ active: false, startTime: 0, duration: 0, hueBase: 180, width: 0, arcHeight: 0, alpha: 0.04 });
  const starburstRef = useRef<{ star: StarData | null; startTime: number }>({ star: null, startTime: 0 });
  const fadeRef = useRef(0);
  const meteorQueueRef = useRef<number>(0);  // pending meteors to spawn
  const showerRef = useRef<{ active: boolean; until: number }>({ active: false, until: 0 });

  // ── Subscribe to engine events for visual triggers ──
  useEffect(() => {
    const unsub = useEventStore.subscribe((state, prev) => {
      if (!prev) return;
      if (!state.events || !prev.events) return;
      if (state.events.length === prev.events.length) return;
      const latest = state.events[state.events.length - 1];
      if (!latest) return;

      switch (latest.kind) {
        case "hypergraph-sync":
          // Graph rebuilt → starburst on a bright star
          if (!isStandardQuality) {
            starburstRef.current = { star: null, startTime: performance.now() / 1000 };
            meteorQueueRef.current += 1; // single meteor
          }
          break;
        case "session-done":
          // Session complete → meteor shower
          if (!isStandardQuality) {
            showerRef.current = { active: true, until: Date.now() + 8000 };
            meteorQueueRef.current += 4;
          }
          break;
        case "session-error":
          // Error → aurora
          if (!isStandardQuality) {
            auroraRef.current = {
              active: true,
              startTime: performance.now() / 1000,
              duration: 8 + Math.random() * 5,
              hueBase: 340 + Math.random() * 30,
              width: typeof window !== "undefined" ? window.innerWidth * 0.6 : 800,
              arcHeight: typeof window !== "undefined" ? window.innerHeight * 0.2 : 150,
              alpha: 0.03 + Math.random() * 0.03,
            };
            meteorQueueRef.current += 1;
          }
          break;
        case "command-executed":
          // Command done → single meteor
          if (!isStandardQuality && Math.random() < 0.4) meteorQueueRef.current += 1;
          break;
      }
    });
    return unsub;
  }, [isStandardQuality]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, isStandardQuality ? 1 : 1.5);
    const activeLayers = layersForQuality(renderQuality);
    const minFrameInterval = isStandardQuality ? 1000 / 30 : 0;
    let w = 0, h = 0;
    let lastDraw = 0;

    function resize() {
      const rect = canvas!.parentElement?.getBoundingClientRect();
      w = rect?.width ?? window.innerWidth;
      h = rect?.height ?? window.innerHeight;
      canvas!.width = w * dpr; canvas!.height = h * dpr;
      canvas!.style.width = `${w}px`; canvas!.style.height = `${h}px`;
    }

    function starHSL(temp: "cool" | "mixed" | "warm" | "nebula"): { h: number; s: number; l: number } {
      const r = Math.random();
      if (variant === "app") {
        switch (temp) {
          case "cool":  return { h: 215 + r * 18, s: 2 + r * 4, l: 72 + r * 14 };
          case "mixed":
            if (r < 0.88) return { h: 215 + r * 18, s: 2 + r * 4, l: 74 + r * 14 };
            return { h: 42 + r * 8, s: 3 + r * 4, l: 70 + r * 12 };
          case "warm":  return { h: 42 + r * 8, s: 3 + r * 4, l: 70 + r * 12 };
          case "nebula": return { h: 220 + r * 18, s: 6 + r * 8, l: 42 + r * 18 };
        }
      }
      switch (temp) {
        case "cool":  return { h: 215 + r * 20, s: 4 + r * 6, l: 78 + r * 12 };
        case "mixed":
          if (r < 0.7) return { h: 215 + r * 20, s: 4 + r * 6, l: 78 + r * 12 };
          if (r < 0.9) return { h: 40 + r * 15, s: 4 + r * 6, l: 74 + r * 10 };
          return { h: 22 + r * 10, s: 6 + r * 8, l: 70 + r * 10 };
        case "warm":
          if (r < 0.55) return { h: 215 + r * 20, s: 4 + r * 6, l: 80 + r * 12 };
          if (r < 0.8) return { h: 38 + r * 15, s: 5 + r * 5, l: 75 + r * 8 };
          return { h: 20 + r * 10, s: 7 + r * 6, l: 68 + r * 10 };
        case "nebula":
          if (r < 0.6) return { h: 220 + r * 30, s: 15 + r * 15, l: 55 + r * 20 };
          return { h: 35 + r * 20, s: 12 + r * 12, l: 50 + r * 15 };
      }
    }

    function galacticDensity(x: number, y: number, t: number): number {
      const cw = Math.max(w, 1), ch = Math.max(h, 1);
      const cx = x / cw - 0.5, cy = y / ch - 0.5;
      // Slow undulation of the band
      const waveShift = Math.sin(t * 0.05) * 0.03 + Math.cos(t * 0.03) * 0.02;
      const distToBelt = Math.abs(cx * 0.5 + cy * 0.866 + waveShift);
      const beltDensity = Math.exp(-distToBelt * distToBelt * 15);
      const noise = Math.sin(cx * 30 + cy * 20 + t * 0.02) * 0.06
                  + Math.cos(cx * 15 - cy * 25 + t * 0.015) * 0.06;
      return Math.min(1, Math.max(0.15, beltDensity + noise));
    }

    function initStars(): StarData[][] {
      return activeLayers.map(layer => {
        const stars: StarData[] = [];
        for (let i = 0; i < layer.count; i++) {
          let sx: number, sy: number, attempts = 0;
          do {
            sx = Math.random() * (w || 1920);
            sy = Math.random() * (h || 1080);
            attempts++;
          } while (layer.useGalacticDensity && attempts < 20 &&
                   Math.random() > galacticDensity(sx, sy, 0));
          const hsl = starHSL(layer.colorTemp);
          const tw = layer.twinkleRange;
          const densityBias = layer.useGalacticDensity ? galacticDensity(sx, sy, 0) : 1;
          stars.push({
            x: sx, y: sy,
            r: layer.minR + Math.random() * (layer.maxR - layer.minR),
            alpha: 0.08 + Math.random() * 0.55,
            h: hsl.h, s: hsl.s, l: hsl.l,
            vx: (Math.random() - 0.5) * layer.speed,
            vy: (Math.random() - 0.5) * layer.speed,
            twinklePhase: Math.random() * Math.PI * 2,
            twinkleSpeed: tw[0] + Math.random() * (tw[1] - tw[0]),
            densityBias,
            hasFlare: layer.colorTemp === "warm" && Math.random() < 0.10,
          });
        }
        return stars;
      });
    }

    // ── Spawn a meteor with consistent direction ──
    function spawnMeteor(fromRadiant: boolean) {
      if (w <= 0 || h <= 0) return;
      let sx: number, sy: number, svx: number, svy: number;
      if (fromRadiant) {
        // Radiate from a point in upper-right quadrant
        const rx = w * (0.6 + Math.random() * 0.3);
        const ry = h * (0.1 + Math.random() * 0.2);
        const angle = -Math.PI / 4 + (Math.random() - 0.5) * 0.6;
        const speed = 400 + Math.random() * 300;
        sx = rx; sy = ry;
        svx = Math.cos(angle) * speed;
        svy = Math.sin(angle) * speed;
      } else {
        // All meteors go same direction: top-right → bottom-left
        sx = Math.random() * w;
        sy = Math.random() * h * 0.4;
        svx = METEOR_DIR.vx + (Math.random() - 0.5) * METEOR_DIR.spread;
        svy = METEOR_DIR.vy + (Math.random() - 0.5) * METEOR_DIR.spread;
      }
      shootersRef.current.push({
        x: sx, y: sy, vx: svx, vy: svy,
        life: 0, duration: 0.5 + Math.random() * 0.5, alpha: 0.35 + Math.random() * 0.45,
        trailParts: [],
      });
    }

    resize();
    starsRef.current = initStars();
    window.addEventListener("resize", resize);

    function onMouseMove(e: MouseEvent) {
      if (w > 0 && h > 0) mouseRef.current = { x: e.clientX / w, y: e.clientY / h };
    }
    if (!isStandardQuality) window.addEventListener("mousemove", onMouseMove);

    let lastTime = performance.now();
    function tick(now: number) {
      if (minFrameInterval > 0 && now - lastDraw < minFrameInterval) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      lastDraw = now;
      const dt = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;
      timeRef.current += dt;
      fadeRef.current = Math.min(fadeRef.current + dt * 0.6, 1);

      const t = timeRef.current;
      const mx = mouseRef.current.x, my = mouseRef.current.y;
      const fa = fadeRef.current;
      const breath = 0.88 + 0.06 * Math.sin(t * 0.14) + 0.03 * Math.sin(t * 0.27)
                   + 0.03 * Math.sin(t * 0.013);

      ctx!.save();
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.clearRect(0, 0, w, h);
      if (!isStandardQuality) drawGalacticVeil(ctx!, w, h, t, fa, breath, mx, my, variant);

      // ── L4 nebula particles ──
      const l4Stars = starsRef.current[4];
      if (!isStandardQuality && l4Stars) {
        for (const s of l4Stars) {
          const nx = s.x + Math.sin(t * 0.15 + s.twinklePhase) * s.r * 1.5;
          const ny = s.y + Math.cos(t * 0.12 + s.twinklePhase) * s.r * 1.5;
          const a = s.alpha * 0.35 * fa * breath;
          if (a < 0.01) continue;
          const grad = ctx!.createRadialGradient(nx, ny, 0, nx, ny, s.r * 3);
          grad.addColorStop(0, `hsla(${s.h}, ${s.s}%, ${s.l}%, ${(a * 0.7).toFixed(3)})`);
          grad.addColorStop(0.5, `hsla(${s.h}, ${s.s}%, ${s.l}%, ${(a * 0.25).toFixed(3)})`);
          grad.addColorStop(1, "transparent");
          ctx!.fillStyle = grad;
          ctx!.beginPath(); ctx!.arc(nx, ny, s.r * 3, 0, Math.PI * 2); ctx!.fill();
        }
      }

      // ── Stars L0-L3 ──
      for (let li = 0; li < 4; li++) {
        const layer = activeLayers[li];
        const stars = starsRef.current[li];
        if (!stars) continue;

        for (const s of stars) {
          s.x += s.vx * dt; s.y += s.vy * dt;
          if (s.x < -10) s.x = w + 10; if (s.x > w + 10) s.x = -10;
          if (s.y < -10) s.y = h + 10; if (s.y > h + 10) s.y = -10;

          const px = s.x + (mx - 0.5) * layer.parallax * w;
          const py = s.y + (my - 0.5) * layer.parallax * h;

          let twinkle: number;
          if (s.twinkleSpeed < 0.01) {
            twinkle = 1;
          } else if (s.r > 2.0) {
            const tp = ((t * s.twinkleSpeed * 0.5 + s.twinklePhase) % (Math.PI * 2)) / (Math.PI * 2);
            const tp1 = ((tp % 1) + 1) % 1;
            twinkle = 0.55 + 0.45 * (tp1 < 0.55 ? Math.sin(tp1 / 0.55 * Math.PI) : Math.sin((tp1 - 0.55) / 0.45 * Math.PI + Math.PI) * 0.4);
          } else {
            twinkle = 0.5 + 0.5 * Math.sin(t * s.twinkleSpeed + s.twinklePhase);
          }

          let burstBoost = 1;
          if (starburstRef.current.startTime > 0) {
            // Starburst affects random L3 star
            if (starburstRef.current.star === null && li === 3) {
              starburstRef.current.star = s;
            }
            if (starburstRef.current.star === s) {
              const age = t - starburstRef.current.startTime;
              if (age < 0.4) burstBoost = 1 + 3 * (age / 0.4);
              else if (age < 2.5) burstBoost = 1 + 3 * Math.exp(-(age - 0.4) * 1.5);
              else { starburstRef.current.star = null; starburstRef.current.startTime = 0; }
            }
          }

          const densityPulse = layer.useGalacticDensity
            ? 0.74 + s.densityBias * 0.30 + Math.sin(t * 0.08 + s.twinklePhase) * 0.07
            : 1;
          const a = s.alpha * twinkle * fa * breath * burstBoost * densityPulse;
          if (a < 0.005) continue;

          const hsl = `hsla(${s.h}, ${s.s}%, ${s.l}%, ${a.toFixed(3)})`;
          ctx!.fillStyle = hsl;
          ctx!.beginPath(); ctx!.arc(px, py, s.r, 0, Math.PI * 2); ctx!.fill();

          if (!isStandardQuality && s.r > 1.8 && a > 0.36) {
            const glowA = a * 0.2;
            const glowGrad = ctx!.createRadialGradient(px, py, s.r * 0.3, px, py, s.r * 2.5);
            glowGrad.addColorStop(0, `hsla(${s.h}, ${s.s}%, ${s.l}%, ${glowA.toFixed(3)})`);
            glowGrad.addColorStop(1, "transparent");
            ctx!.fillStyle = glowGrad;
            ctx!.beginPath(); ctx!.arc(px, py, s.r * 2.5, 0, Math.PI * 2); ctx!.fill();
          }

          if (!isStandardQuality && s.hasFlare && a > 0.46) {
            const flareAlpha = a * 0.06; const flareLen = s.r * 4;
            for (const angle of [0, Math.PI / 2]) {
              const cos = Math.cos(angle), sin = Math.sin(angle);
              const fg = ctx!.createLinearGradient(px - flareLen * cos, py - flareLen * sin, px + flareLen * cos, py + flareLen * sin);
              fg.addColorStop(0, "transparent");
              fg.addColorStop(0.3, `hsla(${s.h}, ${s.s}%, 95%, ${flareAlpha.toFixed(3)})`);
              fg.addColorStop(0.5, `hsla(${s.h}, ${s.s}%, 98%, ${(flareAlpha * 1.5).toFixed(3)})`);
              fg.addColorStop(0.7, `hsla(${s.h}, ${s.s}%, 95%, ${flareAlpha.toFixed(3)})`);
              fg.addColorStop(1, "transparent");
              ctx!.strokeStyle = fg; ctx!.lineWidth = 0.4;
              ctx!.beginPath();
              ctx!.moveTo(px - flareLen * cos, py - flareLen * sin);
              ctx!.lineTo(px + flareLen * cos, py + flareLen * sin);
              ctx!.stroke();
            }
          }
        }
      }

      // ── Event-triggered meteors ──
      const nowMs = Date.now();
      const inShower = !isStandardQuality && showerRef.current.active && nowMs < showerRef.current.until;

      // Process meteor queue
      while (!isStandardQuality && meteorQueueRef.current > 0) {
        spawnMeteor(inShower);
        meteorQueueRef.current--;
        if (inShower && shootersRef.current.length >= 8) break;
      }

      // Clear expired shower
      if (showerRef.current.active && nowMs >= showerRef.current.until) {
        showerRef.current.active = false;
      }

      // Render shooters + trail particles
      for (let i = shootersRef.current.length - 1; !isStandardQuality && i >= 0; i--) {
        const ss = shootersRef.current[i];
        ss.life += dt;
        const rt = ss.life / ss.duration;
        if (rt >= 1) { shootersRef.current.splice(i, 1); continue; }

        // Fade curve: quick in, peak, slow out
        let fade: number;
        if (rt < 0.08) fade = rt / 0.08;
        else if (rt < 0.2) fade = 1;
        else fade = Math.exp(-(rt - 0.2) * 4);

        const px = ss.x + ss.vx * rt, py = ss.y + ss.vy * rt;

        // Spawn trail fragments
        if (rt < 0.5 && Math.random() < 0.4) {
          ss.trailParts.push({
            x: px, y: py,
            vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40,
            life: 0, maxLife: 0.2 + Math.random() * 0.4, alpha: fade * 0.6, size: 0.5 + Math.random() * 1.5,
          });
        }

        // Draw meteor head
        const headGrad = ctx!.createRadialGradient(px, py, 0, px, py, 3);
        headGrad.addColorStop(0, `rgba(255,255,255,${(ss.alpha * fade).toFixed(3)})`);
        headGrad.addColorStop(0.4, `rgba(255,255,255,${(ss.alpha * fade * 0.5).toFixed(3)})`);
        headGrad.addColorStop(1, "transparent");
        ctx!.fillStyle = headGrad;
        ctx!.beginPath(); ctx!.arc(px, py, 3, 0, Math.PI * 2); ctx!.fill();

        // Draw trail
        const trailLen = 60;
        const vnorm = Math.sqrt(ss.vx * ss.vx + ss.vy * ss.vy) || 1;
        const tx = ss.vx / vnorm, ty = ss.vy / vnorm;
        const trailGrad = ctx!.createLinearGradient(px, py, px - tx * trailLen, py - ty * trailLen);
        trailGrad.addColorStop(0, `rgba(255,255,255,${(ss.alpha * fade).toFixed(3)})`);
        trailGrad.addColorStop(1, "rgba(255,255,255,0)");
        ctx!.strokeStyle = trailGrad; ctx!.lineWidth = 2; ctx!.lineCap = "round";
        ctx!.beginPath(); ctx!.moveTo(px, py); ctx!.lineTo(px - tx * trailLen, py - ty * trailLen);
        ctx!.stroke();
      }

      // Render trail fragments (after shooters, so they render behind the head)
      if (!isStandardQuality) {
        for (const ss of shootersRef.current) {
          for (let j = ss.trailParts.length - 1; j >= 0; j--) {
            const tp = ss.trailParts[j];
            tp.life += dt;
            tp.x += tp.vx * dt; tp.y += tp.vy * dt;
            if (tp.life >= tp.maxLife) { ss.trailParts.splice(j, 1); continue; }
            const tf = 1 - tp.life / tp.maxLife;
            ctx!.fillStyle = `rgba(200,220,255,${(tp.alpha * tf).toFixed(3)})`;
            ctx!.beginPath(); ctx!.arc(tp.x, tp.y, tp.size * tf, 0, Math.PI * 2); ctx!.fill();
          }
        }
      }

      // ── Aurora ──
      if (!isStandardQuality && auroraRef.current.active) {
        const au = auroraRef.current;
        const at = t - au.startTime;
        if (at > au.duration) { au.active = false; }
        else {
          const fadeIn = Math.min(at / 1.5, 1);
          const fadeOut = at > au.duration - 2 ? Math.max((au.duration - at) / 2, 0) : 1;
          const af = fadeIn * fadeOut * au.alpha * fa * breath;
          for (let j = 0; j < 4; j++) {
            const arcY = h * 0.05 + j * au.arcHeight * 0.2;
            const waveOffset = Math.sin(at * 0.7 + j) * 20;
            const grad = ctx!.createLinearGradient(0, arcY, 0, arcY + h * 0.25);
            const hue = au.hueBase + j * 8;
            grad.addColorStop(0, `hsla(${hue}, 50%, 60%, ${(af * (0.5 - j * 0.1)).toFixed(3)})`);
            grad.addColorStop(0.5, `hsla(${hue + 15}, 40%, 50%, ${(af * (0.25 - j * 0.05)).toFixed(3)})`);
            grad.addColorStop(1, "transparent");
            ctx!.fillStyle = grad;
            ctx!.beginPath(); ctx!.moveTo(0, arcY);
            for (let px = 0; px <= w; px += 8) {
              const by = arcY + Math.sin(px * 0.008 + at * 0.5 + j * 1.5) * au.arcHeight + waveOffset;
              ctx!.lineTo(px, by);
            }
            ctx!.lineTo(w, h); ctx!.lineTo(0, h); ctx!.closePath(); ctx!.fill();
          }
        }
      }

      ctx!.restore();
      rafRef.current = requestAnimationFrame(tick);
    }

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener("resize", resize);
      if (!isStandardQuality) window.removeEventListener("mousemove", onMouseMove);
    };
  }, [isStandardQuality, renderQuality, variant]);

  const overlayBackground = variant === "app"
    ? [
        "radial-gradient(ellipse 70% 48% at 74% 22%, rgba(220,226,236,0.018) 0%, transparent 68%)",
        "radial-gradient(ellipse 58% 54% at 22% 72%, rgba(190,202,218,0.012) 0%, transparent 72%)",
        "radial-gradient(ellipse 42% 50% at 52% 48%, rgba(228,232,240,0.010) 0%, transparent 74%)",
        "linear-gradient(180deg, rgba(0,0,0,0.18) 0%, transparent 30%, rgba(0,0,0,0.42) 100%)",
      ]
    : [
        "radial-gradient(ellipse 70% 48% at 74% 22%, rgba(125,167,255,0.026) 0%, transparent 68%)",
        "radial-gradient(ellipse 58% 54% at 22% 72%, rgba(244,200,106,0.014) 0%, transparent 72%)",
        "radial-gradient(ellipse 42% 50% at 52% 48%, rgba(82,224,207,0.012) 0%, transparent 74%)",
        "linear-gradient(180deg, rgba(0,0,0,0.12) 0%, transparent 30%, rgba(0,0,0,0.36) 100%)",
      ];

  return (
    <div className="starfield">
      <canvas ref={canvasRef} className="starfield-canvas" />
      <div style={{
        position: "absolute", inset: 0, pointerEvents: "none", zIndex: 0,
        background: overlayBackground.join(", "),
      }} />
    </div>
  );
}

function drawGalacticVeil(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  fade: number,
  breath: number,
  mx: number,
  my: number,
  variant: "brand" | "app",
) {
  const px = (mx - 0.5) * w * 0.025;
  const py = (my - 0.5) * h * 0.025;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";

  const beltShift = Math.sin(t * 0.028) * h * 0.035;
  const belt = ctx.createLinearGradient(0, h * 0.18 + beltShift + py, w, h * 0.78 + beltShift - py);
  const beltAlpha = 0.025 * fade * breath;
  belt.addColorStop(0, "rgba(0,0,0,0)");
  if (variant === "app") {
    belt.addColorStop(0.35, `rgba(220,226,236,${(beltAlpha * 0.72).toFixed(3)})`);
    belt.addColorStop(0.50, `rgba(200,215,235,${(beltAlpha * 0.42).toFixed(3)})`);
    belt.addColorStop(0.65, `rgba(228,232,240,${(beltAlpha * 0.46).toFixed(3)})`);
  } else {
    belt.addColorStop(0.35, `rgba(125,167,255,${beltAlpha.toFixed(3)})`);
    belt.addColorStop(0.50, `rgba(244,200,106,${(beltAlpha * 0.55).toFixed(3)})`);
    belt.addColorStop(0.65, `rgba(82,224,207,${(beltAlpha * 0.65).toFixed(3)})`);
  }
  belt.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = belt;
  ctx.fillRect(0, 0, w, h);

  const well = ctx.createRadialGradient(w * 0.52 + px, h * 0.48 + py, 0, w * 0.52 + px, h * 0.48 + py, Math.max(w, h) * 0.72);
  if (variant === "app") {
    well.addColorStop(0, `rgba(220,226,236,${(0.026 * fade).toFixed(3)})`);
    well.addColorStop(0.36, `rgba(200,215,235,${(0.012 * fade).toFixed(3)})`);
  } else {
    well.addColorStop(0, `rgba(125,167,255,${(0.035 * fade).toFixed(3)})`);
    well.addColorStop(0.36, `rgba(82,224,207,${(0.016 * fade).toFixed(3)})`);
  }
  well.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = well;
  ctx.fillRect(0, 0, w, h);

  ctx.restore();
}
