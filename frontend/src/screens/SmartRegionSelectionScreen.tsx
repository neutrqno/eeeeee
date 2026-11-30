import { useEffect, useMemo, useState } from "react";
import type { InspectResult, RegionBox, SpatialCell, StegoMode } from "../api/client";
import { formatBytes } from "../components/ImageDropzone";

interface SmartRegionSelectionScreenProps {
  coverFile: File | null;
  analysisResult: InspectResult | null;
  selectedMode: StegoMode;
  manualCellIndices: number[];
  onChangeSelection: (params: {
    mode: StegoMode;
    manualCellIndices: number[];
    regionBox: RegionBox | null;
  }) => void;
  onConfirmAndContinue: () => void;
  onGoToAnalysis: () => void;
  onLoadSample: () => void;
}

export function computeBoundingBoxForCells(
  cells: SpatialCell[],
  indices: number[]
): RegionBox | null {
  const chosen = cells.filter((c) => indices.includes(c.index));
  if (chosen.length === 0) return null;
  const minX = Math.min(...chosen.map((c) => c.x));
  const minY = Math.min(...chosen.map((c) => c.y));
  const maxX = Math.max(...chosen.map((c) => c.x + c.width));
  const maxY = Math.max(...chosen.map((c) => c.y + c.height));
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function SmartRegionSelectionScreen({
  coverFile,
  analysisResult,
  selectedMode,
  manualCellIndices,
  onChangeSelection,
  onConfirmAndContinue,
  onGoToAnalysis,
  onLoadSample,
}: SmartRegionSelectionScreenProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [zoomPct, setZoomPct] = useState(100);
  const [inspectedIndex, setInspectedIndex] = useState<number>(0);

  useEffect(() => {
    if (!coverFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  const cells = analysisResult?.spatialGrid ?? [];
  const isManualMode = selectedMode === "manual";

  // Pick initial best REC cell to inspect when analysis arrives
  useEffect(() => {
    if (cells.length === 0) return;
    const best = cells.reduce((acc, c) =>
      c.suitabilityScore > acc.suitabilityScore ? c : acc
    );
    setInspectedIndex(best.index);
  }, [analysisResult]);

  const inspectedCell: SpatialCell | null =
    cells.find((c) => c.index === inspectedIndex) ?? cells[0] ?? null;

  const activeCells = useMemo(() => {
    if (isManualMode) {
      return cells.filter((c) => manualCellIndices.includes(c.index));
    }
    return cells.filter((c) => c.classification === "REC");
  }, [cells, isManualMode, manualCellIndices]);

  const activeSafeCapacity = useMemo(() => {
    if (isManualMode) {
      const box = computeBoundingBoxForCells(cells, manualCellIndices);
      if (!box) return 0;
      return Math.max(0, Math.floor((box.width * box.height * 3) / 8) - 9);
    }
    return analysisResult?.recommendedCapacityBytes ?? 0;
  }, [isManualMode, cells, manualCellIndices, analysisResult]);

  const activeBox = useMemo(() => {
    if (!isManualMode) return null;
    return computeBoundingBoxForCells(cells, manualCellIndices);
  }, [isManualMode, cells, manualCellIndices]);

  const handleCellClick = (cell: SpatialCell) => {
    setInspectedIndex(cell.index);
    const exists = manualCellIndices.includes(cell.index);
    const nextIndices = exists
      ? manualCellIndices.filter((i) => i !== cell.index)
      : [...manualCellIndices, cell.index];
    onChangeSelection({
      mode: "manual",
      manualCellIndices: nextIndices,
      regionBox: computeBoundingBoxForCells(cells, nextIndices),
    });
  };

  const handleSwitchMode = (mode: "recommended" | "manual") => {
    if (mode === "manual") {
      const seed =
        manualCellIndices.length > 0
          ? manualCellIndices
          : inspectedCell
          ? [inspectedCell.index]
          : [];
      onChangeSelection({
        mode: "manual",
        manualCellIndices: seed,
        regionBox: computeBoundingBoxForCells(cells, seed),
      });
    } else {
      onChangeSelection({
        mode: "recommended",
        manualCellIndices,
        regionBox: null,
      });
    }
  };

  // Build SVG path for Local Frequency Distribution curve from real 16-bin histogram
  const svgCurve = useMemo(() => {
    const hist = inspectedCell?.frequencyHistogram ?? Array(16).fill(0);
    const width = 320;
    const height = 96;
    const stepX = width / Math.max(1, hist.length - 1);
    const points = hist.map((val, idx) => {
      const x = idx * stepX;
      const y = height - 8 - (val / 100) * (height - 18);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const linePath = `M ${points.join(" L ")}`;
    const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;
    return { linePath, areaPath };
  }, [inspectedCell]);

  if (!analysisResult || !coverFile) {
    return (
      <div className="border border-white/10 bg-[#0f1013]/82 p-10 text-center space-y-4">
        <span
          className="material-symbols-outlined text-[#ceff00] text-3xl"
          aria-hidden="true"
        >
          grid_on
        </span>
        <h1 className="text-xl font-bold text-[#ffffff]">
          No Analyzed Carrier Loaded
        </h1>
        <p className="text-sm text-[#a0a0a8] max-w-md mx-auto">
          Upload and analyze a lossless PNG, BMP, or TIFF image first to inspect its
          8×6 spatial texture grid, or load a sample carrier immediately.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onGoToAnalysis}
            className="px-4 py-2 bg-[#ffffff] text-[#000000] hover:bg-[#e5e5e5] text-sm font-semibold cursor-pointer"
          >
            Go to Image Analysis
          </button>
          <button
            type="button"
            onClick={onLoadSample}
            className="px-4 py-2 bg-[#161618] border border-white/10 text-[#ececee] hover:bg-white/5 text-sm font-medium cursor-pointer"
          >
            Load Sample Cover
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1.5">
          <p className="eyebrow text-[#ceff00]">
            03 / Spatial Analysis · Lossless {analysisResult.imageInfo.format} ·{" "}
            {analysisResult.imageInfo.width}×{analysisResult.imageInfo.height}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#ffffff]">
            Smart Region Selection
          </h1>
          <p className="text-sm text-[#a0a0a8]">
            Inspect spatial complexity grid and select optimal embedding regions
          </p>
        </div>

        <div className="border border-white/10 bg-[#161618] px-3.5 py-2 flex items-center gap-2 text-xs font-mono tabular-nums shrink-0">
          <span
            className="material-symbols-outlined text-[#ceff00]"
            aria-hidden="true"
          >
            shield
          </span>
          <span className="text-[#a0a0a8]">Total Safe Capacity:</span>
          <span className="text-[#ffffff] font-semibold">
            {formatBytes(activeSafeCapacity)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Carrier Canvas + 8x6 Spatial Grid + Radar Sweep */}
        <div className="lg:col-span-8 border border-white/10 bg-[#0f1013]/82 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-semibold text-[#ffffff]">
                Carrier Canvas
              </span>
              <span className="eyebrow px-2 py-0.5 bg-[#161618] border border-white/10 text-[#ceff00]">
                8 × 6 Matrix
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                id="toggle-grid-btn"
                type="button"
                onClick={() => setShowGrid((prev) => !prev)}
                className={`px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  showGrid
                    ? "bg-[#1d1d20] border-white/10 border-l-2 border-l-[#ceff00] text-[#ffffff]"
                    : "bg-[#161618] border-white/10 text-[#a0a0a8] hover:text-white"
                }`}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  grid_on
                </span>
                <span>Grid Overlay</span>
              </button>

              <div className="flex items-center border border-white/10 bg-[#161618] font-mono text-xs tabular-nums">
                <button
                  id="zoom-out-btn"
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setZoomPct((z) => Math.max(75, z - 25))}
                  className="px-2.5 py-1.5 text-[#a0a0a8] hover:text-white hover:bg-white/5 cursor-pointer"
                >
                  −
                </button>
                <span className="px-2.5 py-1.5 text-[#ececee] border-x border-white/10">
                  {zoomPct}%
                </span>
                <button
                  id="zoom-in-btn"
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setZoomPct((z) => Math.min(175, z + 25))}
                  className="px-2.5 py-1.5 text-[#a0a0a8] hover:text-white hover:bg-white/5 cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          {/* Canvas Viewport */}
          <div className="border border-white/10 bg-[#161618] overflow-auto max-h-[520px] p-2">
            <div
              className="relative mx-auto overflow-hidden select-none"
              style={{
                width: `${zoomPct}%`,
                maxWidth: zoomPct <= 100 ? "100%" : "none",
                aspectRatio: `${analysisResult.imageInfo.width} / ${analysisResult.imageInfo.height}`,
              }}
            >
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt={coverFile.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-fill block"
                />
              )}

              {/* Animated Radar Sweep Beam */}
              <div
                id="radar-sweep-beam"
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-transparent via-[#ceff00]/15 to-[#ceff00]/35 border-b border-[#ceff00]/60 radar-sweep-beam"
              />

              {/* Active Manual Bounding Box Overlay */}
              {isManualMode && activeBox && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute border-2 border-dashed border-[#ceff00] bg-[#ceff00]/5 z-10"
                  style={{
                    left: `${(activeBox.x / analysisResult.imageInfo.width) * 100}%`,
                    top: `${(activeBox.y / analysisResult.imageInfo.height) * 100}%`,
                    width: `${(activeBox.width / analysisResult.imageInfo.width) * 100}%`,
                    height: `${(activeBox.height / analysisResult.imageInfo.height) * 100}%`,
                  }}
                />
              )}

              {/* 8x6 Spatial Matrix Overlay */}
              {showGrid && (
                <div
                  id="spatial-grid"
                  className="absolute inset-0 grid grid-cols-8 grid-rows-6"
                >
                  {cells.map((cell) => {
                    const isInspected = cell.index === inspectedIndex;
                    const isManualSelected = manualCellIndices.includes(cell.index);
                    const isSelected = isManualMode
                      ? isManualSelected
                      : cell.classification === "REC";

                    return (
                      <button
                        key={cell.id}
                        type="button"
                        onClick={() => handleCellClick(cell)}
                        title={`${cell.id} · ${cell.classification} · Score ${cell.suitabilityScore}/100`}
                        className={`relative border border-white/15 flex flex-col justify-between p-1 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-[#ceff00]/20 hover:bg-[#ceff00]/30"
                            : cell.classification === "AVOID"
                            ? "bg-red-950/35 hover:bg-red-900/40"
                            : "bg-[#0f1013]/25 hover:bg-white/10"
                        } ${isInspected ? "ring-1 ring-inset ring-[#ffffff]" : ""}`}
                      >
                        <div className="flex items-center justify-between gap-1 w-full">
                          <span className="text-[9px] font-mono text-[#ffffff] bg-[#0f1013]/80 px-1 leading-tight">
                            {cell.id}
                          </span>
                          <span
                            className={`text-[9px] font-mono px-1 leading-tight ${
                              isManualMode && isManualSelected
                                ? "bg-[#ceff00] text-[#161618] font-semibold"
                                : cell.classification === "REC"
                                ? "bg-[#ceff00]/90 text-[#161618] font-semibold"
                                : cell.classification === "AVOID"
                                ? "bg-red-950/90 text-red-200"
                                : "bg-[#161618]/85 text-[#a0a0a8]"
                            }`}
                          >
                            {isManualMode && isManualSelected
                              ? "MANUAL"
                              : cell.classification}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-[#ececee] bg-[#0f1013]/75 px-1 self-end tabular-nums leading-tight">
                          {cell.suitabilityScore}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Bottom HUD Metrics Bar */}
          <div className="relative overflow-hidden border border-white/10 bg-[#161618] px-3.5 py-2 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
            <span
              className="pointer-events-none absolute inset-y-0 w-16 bg-gradient-to-r from-transparent via-white/10 to-transparent hud-sheen-sweep"
              aria-hidden="true"
            />
            <div className="flex flex-wrap items-center gap-4">
              <span>
                <span className="text-[#82828b]">EDGE ENTROPY: </span>
                <span className="text-[#ceff00] font-semibold">
                  {analysisResult.edgeDensityPct}%
                </span>
              </span>
              <span>
                <span className="text-[#82828b]">NOISE FLOOR: </span>
                <span className="text-[#ffffff]">{analysisResult.noiseFloor}</span>
              </span>
              <span>
                <span className="text-[#82828b]">ACTIVE: </span>
                <span className="text-[#ececee]">
                  {activeCells.length} / 48 cells
                </span>
              </span>
            </div>

            {isManualMode && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const recIndices = cells
                      .filter((c) => c.classification === "REC")
                      .map((c) => c.index);
                    onChangeSelection({
                      mode: "manual",
                      manualCellIndices: recIndices,
                      regionBox: computeBoundingBoxForCells(cells, recIndices),
                    });
                  }}
                  className="text-[#ceff00] hover:underline cursor-pointer"
                >
                  Seed REC
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeSelection({
                      mode: "manual",
                      manualCellIndices: [],
                      regionBox: null,
                    })
                  }
                  className="text-[#a0a0a8] hover:text-white hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Legend + Selected Region Inspector + Selection Mode */}
        <div className="lg:col-span-4 space-y-4">
          {/* 1. Region Classification Legend */}
          <div className="border border-white/10 bg-[#0f1013]/82 p-4 space-y-3">
            <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
              <span
                className="material-symbols-outlined text-[#ceff00]"
                aria-hidden="true"
              >
                layers
              </span>
              <span className="eyebrow text-[#ececee]">Region Classification</span>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#b8b8bf]">Recommended (High Texture)</span>
                <span className="eyebrow px-2 py-0.5 bg-[#ceff00] text-[#161618] font-semibold">
                  REC
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#b8b8bf]">Manually Selected</span>
                <span className="eyebrow px-2 py-0.5 bg-[#1d1d20] border border-[#ceff00]/60 text-[#ceff00]">
                  MANUAL
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#b8b8bf]">Low-Suitability (Smooth)</span>
                <span className="eyebrow px-2 py-0.5 bg-[#161618] border border-white/10 text-[#82828b]">
                  AVOID
                </span>
              </div>
            </div>
          </div>

          {/* 2. Selected Region Inspector */}
          <div className="border border-white/10 bg-[#0f1013]/82 p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <span className="eyebrow text-[#ececee]">
                Selected Region Inspector
              </span>
              {inspectedCell && (
                <span
                  className={`eyebrow px-2 py-0.5 font-semibold ${
                    inspectedCell.classification === "REC"
                      ? "bg-[#ceff00] text-[#161618]"
                      : inspectedCell.classification === "AVOID"
                      ? "bg-red-950/80 border border-red-500/40 text-red-200"
                      : "bg-[#1d1d20] border border-white/10 text-[#ececee]"
                  }`}
                >
                  {inspectedCell.classification}
                </span>
              )}
            </div>

            {inspectedCell && (
              <>
                <div className="space-y-1">
                  <div className="text-lg font-mono font-semibold text-[#ffffff] tabular-nums">
                    {inspectedCell.id}{" "}
                    <span className="text-xs font-normal text-[#a0a0a8]">
                      (Col {inspectedCell.col}, Row {inspectedCell.row})
                    </span>
                  </div>
                  <p className="text-xs font-mono text-[#82828b] tabular-nums">
                    Coordinates: X: {inspectedCell.x}px, Y: {inspectedCell.y}px,{" "}
                    {inspectedCell.width}×{inspectedCell.height}px
                  </p>
                </div>

                <div className="grid grid-cols-2 border border-white/10 bg-[#161618] divide-x divide-y divide-white/10 font-mono tabular-nums">
                  <div className="p-3">
                    <span className="eyebrow text-[#82828b] block">
                      Suitability Score
                    </span>
                    <span className="mt-1 block text-sm font-semibold text-[#ceff00]">
                      {inspectedCell.suitabilityScore} / 100
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="eyebrow text-[#82828b] block">
                      Available Capacity
                    </span>
                    <span className="mt-1 block text-sm font-semibold text-[#ffffff]">
                      {(inspectedCell.capacityBytes / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="eyebrow text-[#82828b] block">Edge Density</span>
                    <span className="mt-1 block text-xs text-[#ececee]">
                      {inspectedCell.edgeDensityPct}%
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="eyebrow text-[#82828b] block">Variance</span>
                    <span className="mt-1 block text-xs text-[#ececee]">
                      {inspectedCell.localVariance}
                    </span>
                  </div>
                </div>

                <div className="border border-white/10 bg-[#161618] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="eyebrow text-[#a0a0a8]">
                      Local Frequency Distribution
                    </span>
                    <span className="text-[11px] font-mono text-[#ceff00]">
                      {inspectedCell.classification === "REC"
                        ? "Optimal"
                        : inspectedCell.classification}
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 320 96"
                    className="w-full h-24 bg-[#0f1013] border border-white/10"
                    role="img"
                    aria-label="Local frequency distribution curve"
                  >
                    <defs>
                      <linearGradient id="freqFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#ceff00" stopOpacity="0.32" />
                        <stop offset="100%" stopColor="#ceff00" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>
                    <path
                      d={svgCurve.areaPath}
                      fill="url(#freqFill)"
                      className="transition-all duration-300"
                    />
                    <path
                      d={svgCurve.linePath}
                      fill="none"
                      stroke="#ceff00"
                      strokeWidth="1.75"
                      className="transition-all duration-300"
                    />
                  </svg>
                </div>
              </>
            )}
          </div>

          {/* 3. Selection Mode + Confirm CTA */}
          <div className="border border-white/10 bg-[#0f1013]/82 p-4 space-y-3">
            <span className="eyebrow text-[#a0a0a8] block">Selection Mode</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleSwitchMode("recommended")}
                className={`px-3 py-2 text-xs font-medium border transition-colors cursor-pointer ${
                  !isManualMode
                    ? "bg-[#1d1d20] border-white/10 border-l-2 border-l-[#ceff00] text-[#ffffff]"
                    : "bg-[#161618] border-white/10 text-[#a0a0a8] hover:text-white"
                }`}
              >
                Use Recommended Regions
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode("manual")}
                className={`px-3 py-2 text-xs font-medium border transition-colors cursor-pointer ${
                  isManualMode
                    ? "bg-[#1d1d20] border-white/10 border-l-2 border-l-[#ceff00] text-[#ffffff]"
                    : "bg-[#161618] border-white/10 text-[#a0a0a8] hover:text-white"
                }`}
              >
                Manual Grid Selection
              </button>
            </div>

            <button
              type="button"
              disabled={isManualMode && !activeBox}
              onClick={onConfirmAndContinue}
              className="relative overflow-hidden w-full py-2.5 px-4 bg-[#ffffff] text-[#000000] hover:bg-[#e5e5e5] disabled:opacity-40 disabled:cursor-not-allowed text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <span
                className="pointer-events-none absolute inset-y-0 w-12 bg-gradient-to-r from-transparent via-black/15 to-transparent hud-sheen-sweep"
                aria-hidden="true"
              />
              <span className="material-symbols-outlined" aria-hidden="true">
                lock
              </span>
              <span>Confirm Region &amp; Hide Secret</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
