import { useCallback, useEffect, useRef, useState } from "react";
import { EMERGE_MIN_STAGE_MS } from "../types/view";

interface Options {
  enabled: boolean;
  dataReady: boolean;
}

export function useEmergenceFlow({ enabled, dataReady }: Options) {
  const [stage, setStage] = useState(0);
  const emerged = useRef(false);

  const reset = useCallback(() => {
    setStage(0);
    emerged.current = false;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (emerged.current) return;
    emerged.current = true;
    const t0 = Date.now();
    const timers: ReturnType<typeof setTimeout>[] = [];

    const advance = (nextStage: number) => {
      const elapsed = Date.now() - t0;
      const minWait = EMERGE_MIN_STAGE_MS[nextStage] ?? 0;
      const delay = Math.max(0, minWait - elapsed);
      const timer = setTimeout(() => {
        setStage((prev) => Math.max(prev, nextStage));
      }, delay);
      timers.push(timer);
    };

    advance(1);
    advance(2);
    advance(3);

    return () => { timers.forEach(clearTimeout); };
  }, [enabled]);

  useEffect(() => {
    if (dataReady) {
      setStage(3);
    }
  }, [dataReady]);

  return { stage, reset };
}
