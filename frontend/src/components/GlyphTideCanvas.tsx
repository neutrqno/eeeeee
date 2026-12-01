import { useEffect, useRef } from "react";

export interface BackgroundSettings {
  color: string;
  background: string;
  speed: number;
  characters: string;
}

export const DEFAULT_BACKGROUND_SETTINGS: BackgroundSettings = {
  color: "#B8BDC6",
  background: "#17142E",
  speed: 1.0,
  characters: " .:-+*=%@#",
};

const GRID_STEP = 14;
const GRID_START = 7;
const FROZEN_ELAPSED_SECONDS = 2.5;

interface GlyphTideCanvasProps {
  settings?: BackgroundSettings;
}

export function GlyphTideCanvas({
  settings = DEFAULT_BACKGROUND_SETTINGS,
}: GlyphTideCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const settingsRef = useRef<BackgroundSettings>(settings);
  const drawCurrentRef = useRef<(() => void) | null>(null);

  settingsRef.current = settings;

  useEffect(() => {
    drawCurrentRef.current?.();
  }, [settings.color, settings.background, settings.speed, settings.characters]);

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

      const { color, background, characters } = settingsRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = background || DEFAULT_BACKGROUND_SETTINGS.background;
      ctx.fillRect(0, 0, width, height);

      if (!characters || characters.length === 0) return;

      ctx.font = '12px "Geist Mono", "SFMono-Regular", Menlo, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = color || DEFAULT_BACKGROUND_SETTINGS.color;

      const s = seconds;

      for (let y = GRID_START; y < height; y += GRID_STEP) {
        const yWarp = Math.sin(y * 0.045 + s * 0.6) * 2;
        for (let x = GRID_START; x < width; x += GRID_STEP) {
          const w1 = 0.5 + 0.5 * Math.sin(x * 0.03 + s * 1.1 + yWarp);
          const w2 = 0.5 + 0.5 * Math.sin((x + y) * 0.012 - s * 0.8);
          const v = w1 * 0.65 + w2 * 0.35;

          const idx = Math.min(
            characters.length - 1,
            Math.floor(v * characters.length)
          );
          const ch = characters[idx];
          if (ch === " ") continue;

          ctx.globalAlpha = 0.2 + 0.8 * v;
          ctx.fillText(ch, x, y);
        }
      }
    };

    drawCurrentRef.current = () => {
      if (prefersReducedMotion) {
        drawFrame(FROZEN_ELAPSED_SECONDS * settingsRef.current.speed);
      } else {
        drawFrame(elapsedSeconds);
      }
    };

    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);

      drawCurrentRef.current?.();
    };

    const tick = (timestamp: number) => {
      if (prefersReducedMotion) {
        drawFrame(FROZEN_ELAPSED_SECONDS * settingsRef.current.speed);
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
        elapsedSeconds += delta * settingsRef.current.speed;
      }
      lastTimestamp = timestamp;

      drawFrame(elapsedSeconds);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (prefersReducedMotion) {
        drawFrame(FROZEN_ELAPSED_SECONDS * settingsRef.current.speed);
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
      drawCurrentRef.current = null;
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
