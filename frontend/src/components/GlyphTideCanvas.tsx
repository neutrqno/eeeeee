import { useEffect, useRef } from "react";

const CHARACTERS = " .:-+*=%@#";
const GRID_STEP = 14;
const GRID_START = 7;
const FROZEN_ELAPSED_SECONDS = 2.5;

export function GlyphTideCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let elapsedSeconds = 0;
    let lastTimestamp: number | null = null;
    let rafId: number | null = null;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let prefersReducedMotion = reducedMotionQuery.matches;

    const drawFrame = (seconds: number) => {
      if (width <= 0 || height <= 0) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#0f1013";
      ctx.fillRect(0, 0, width, height);

      ctx.font = '12px "Geist Mono", "SFMono-Regular", Menlo, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#b8bdc6";

      const s = seconds * 1.0;

      for (let y = GRID_START; y < height; y += GRID_STEP) {
        const yWarp = Math.sin(y * 0.045 + s * 0.6) * 2;
        for (let x = GRID_START; x < width; x += GRID_STEP) {
          const w1 = 0.5 + 0.5 * Math.sin(x * 0.03 + s * 1.1 + yWarp);
          const w2 = 0.5 + 0.5 * Math.sin((x + y) * 0.012 - s * 0.8);
          const v = w1 * 0.65 + w2 * 0.35;

          const idx = Math.min(
            CHARACTERS.length - 1,
            Math.floor(v * CHARACTERS.length)
          );
          const ch = CHARACTERS[idx];
          if (ch === " ") continue;

          ctx.globalAlpha = 0.2 + 0.8 * v;
          ctx.fillText(ch, x, y);
        }
      }
    };

    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);

      if (prefersReducedMotion) {
        drawFrame(FROZEN_ELAPSED_SECONDS);
      } else {
        drawFrame(elapsedSeconds);
      }
    };

    const tick = (timestamp: number) => {
      if (prefersReducedMotion) {
        drawFrame(FROZEN_ELAPSED_SECONDS);
        rafId = null;
        return;
      }

      if (document.hidden) {
        lastTimestamp = null;
        rafId = null;
        return;
      }

      if (lastTimestamp !== null) {
        const delta = Math.min(0.1, (timestamp - lastTimestamp) / 1000);
        elapsedSeconds += delta;
      }
      lastTimestamp = timestamp;

      drawFrame(elapsedSeconds);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (prefersReducedMotion) {
        drawFrame(FROZEN_ELAPSED_SECONDS);
        return;
      }
      if (!document.hidden && rafId === null) {
        lastTimestamp = null;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTimestamp = null;
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const handleReducedMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      stopLoop();
      startLoop();
    };

    const resizeObserver = new ResizeObserver(() => {
      syncCanvasSize();
    });
    resizeObserver.observe(canvas);

    document.addEventListener("visibilitychange", handleVisibilityChange);
    reducedMotionQuery.addEventListener("change", handleReducedMotionChange);

    syncCanvasSize();
    startLoop();

    return () => {
      stopLoop();
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      reducedMotionQuery.removeEventListener("change", handleReducedMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-0"
    />
  );
}
