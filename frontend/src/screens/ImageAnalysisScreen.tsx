import { useEffect, useState } from "react";
import type { InspectResult } from "../api/client";
import { formatBytes, ImageDropzone } from "../components/ImageDropzone";

interface ImageAnalysisScreenProps {
  coverFile: File | null;
  analysisResult: InspectResult | null;
  isAnalyzing: boolean;
  error: string | null;
  onSelectFile: (file: File | null) => void;
  onValidationError: (msg: string | null) => void;
  onResetSample: () => void;
  onRetryAnalysis: () => void;
  onProceedToRegions: () => void;
  onProceedToHide: () => void;
}

export function ImageAnalysisScreen({
  coverFile,
  analysisResult,
  isAnalyzing,
  error,
  onSelectFile,
  onValidationError,
  onResetSample,
  onRetryAnalysis,
  onProceedToRegions,
  onProceedToHide,
}: ImageAnalysisScreenProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pixelZoom, setPixelZoom] = useState<"fit" | "1:1">("fit");
  const [viewLayer, setViewLayer] = useState<"carrier" | "texture">("carrier");

  useEffect(() => {
    if (!coverFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  const info = analysisResult?.imageInfo;
  const safeRatio =
    info && info.capacityBytes > 0
      ? Math.round((info.safeCapacityBytes / info.capacityBytes) * 100)
      : 0;

  const variancePct = analysisResult
    ? Math.min(100, Math.round((analysisResult.localVariance / 6500) * 100))
    : 0;
  const noisePct = analysisResult
    ? Math.min(100, Math.max(4, Math.round(analysisResult.noiseFloor * 100)))
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1.5">
          <p className="eyebrow text-[#ceff00]">02 / Cover Telemetry</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#ffffff]">
            Image Analysis
          </h1>
          <p className="text-sm text-[#a0a0a8]">
            Evaluate cover image suitability, capacity, and spatial texture density
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onResetSample}
            className="px-4 py-2 bg-[#161618] border border-white/10 text-[#ececee] hover:bg-white/5 text-sm font-medium transition-colors whitespace-nowrap flex items-center gap-2 cursor-pointer"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              refresh
            </span>
            <span>Reset Sample</span>
          </button>
          <button
            type="button"
            disabled={!analysisResult || isAnalyzing}
            onClick={onProceedToHide}
            className="px-4 py-2 bg-[#161618] border border-white/10 text-[#ececee] hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            Direct to Hide Secret
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Dropzone + Large Carrier Preview */}
        <div className="lg:col-span-6 border border-white/10 bg-[#0f1013]/82 p-5 space-y-5">
          <ImageDropzone
            dropzoneId="dropzone"
            inputId="cover-file-input"
            label="Lossless Cover Image"
            file={coverFile}
            onFileSelect={onSelectFile}
            onValidationError={onValidationError}
            onResetSample={onResetSample}
          />

          {error && (
            <div
              role="alert"
              className="border border-red-500/40 border-l-2 border-l-red-500 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200 flex items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <span
                  className="material-symbols-outlined text-red-400 shrink-0"
                  aria-hidden="true"
                >
                  error
                </span>
                <span>{error}</span>
              </div>
              {coverFile && (
                <button
                  type="button"
                  onClick={onRetryAnalysis}
                  className="eyebrow px-2.5 py-1 border border-red-400/40 bg-red-900/40 text-red-100 hover:bg-red-900/70 shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {isAnalyzing && (
            <div className="border border-white/10 border-l-2 border-l-[#ceff00] bg-[#161618] px-4 py-3 flex items-center gap-3 text-xs font-mono text-[#ececee]">
              <span
                className="material-symbols-outlined text-[#ceff00] animate-spin"
                aria-hidden="true"
              >
                progress_activity
              </span>
              <span>Computing spatial gradient matrix &amp; LSB capacity...</span>
            </div>
          )}

          {!analysisResult ? (
            <div className="border border-white/10 bg-[#161618]/80 px-6 py-20 text-center space-y-3">
              <span
                className="material-symbols-outlined text-[#82828b] text-3xl"
                aria-hidden="true"
              >
                radar
              </span>
              <p className="text-sm font-medium text-[#ececee]">
                Upload a lossless image to run backend analysis
              </p>
              <p className="text-xs text-[#82828b] max-w-md mx-auto leading-relaxed">
                Supports PNG, 24/32-bit BMP, and TIFF carriers up to 64 MB. Lossy
                formats such as JPEG and WebP are rejected to protect LSB integrity.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center border border-white/10 bg-[#161618]">
                  <button
                    type="button"
                    onClick={() => setViewLayer("carrier")}
                    className={`px-3 py-1 text-xs font-medium cursor-pointer ${
                      viewLayer === "carrier"
                        ? "bg-[#1d1d20] text-[#ffffff] border-l-2 border-l-[#ceff00]"
                        : "text-[#a0a0a8] hover:text-white"
                    }`}
                  >
                    Carrier
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewLayer("texture")}
                    className={`px-3 py-1 text-xs font-medium cursor-pointer ${
                      viewLayer === "texture"
                        ? "bg-[#1d1d20] text-[#ffffff] border-l-2 border-l-[#ceff00]"
                        : "text-[#a0a0a8] hover:text-white"
                    }`}
                  >
                    Texture Map
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setPixelZoom((prev) => (prev === "fit" ? "1:1" : "fit"))
                  }
                  className="eyebrow px-2.5 py-1.5 border border-white/10 bg-[#161618] text-[#ceff00] hover:bg-white/5 transition-colors cursor-pointer"
                >
                  {pixelZoom === "1:1" ? "1:1 PIXEL · 100%" : "FIT VIEW"}
                </button>
              </div>

              <div className="relative border border-white/10 bg-[#161618] p-2 overflow-auto max-h-[380px]">
                <span className="eyebrow px-2 py-0.5 bg-[#0f1013]/90 border border-white/10 text-[#ceff00] absolute top-3.5 right-3.5 z-10">
                  {pixelZoom === "1:1" ? "1:1 PIXEL · 100%" : "FIT PREVIEW"}
                </span>
                <img
                  src={
                    viewLayer === "texture"
                      ? analysisResult.textureMapDataUrl
                      : previewUrl ?? analysisResult.textureMapDataUrl
                  }
                  alt={
                    viewLayer === "texture"
                      ? "Computed gradient texture map"
                      : coverFile?.name ?? "Uploaded carrier preview"
                  }
                  referrerPolicy="no-referrer"
                  className={
                    pixelZoom === "1:1"
                      ? "max-w-none mx-auto"
                      : "w-full max-h-[340px] object-contain mx-auto"
                  }
                />
              </div>

              {info && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono border border-white/10 bg-[#161618] px-3.5 py-2.5 tabular-nums">
                  <span className="text-[#ffffff] truncate max-w-[260px]">
                    {coverFile?.name ?? "carrier.png"}
                  </span>
                  <span className="text-[#ceff00]">
                    RGB {info.bitDepth * 3}-bit · Lossless
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Stacked Telemetry Cards */}
        <div className="lg:col-span-6 space-y-4">
          {!analysisResult || !info ? (
            <div className="border border-white/10 bg-[#0f1013]/82 p-8 text-center space-y-3">
              <span className="eyebrow text-[#82828b] block">
                Telemetry Standby
              </span>
              <p className="text-sm text-[#a0a0a8]">
                Load a PNG, BMP, or TIFF file on the left (or click{" "}
                <strong className="text-[#ececee]">Reset Sample</strong>) to
                compute dimensions, LSB capacity, edge density, and spatial variance.
              </p>
            </div>
          ) : (
            <>
              {/* 1. Analysis Status */}
              <div className="border border-white/10 bg-[#0f1013]/82 p-4 flex flex-wrap items-center justify-between gap-3">
                <span className="eyebrow text-[#a0a0a8]">Analysis Status</span>
                <span
                  className={`eyebrow px-2.5 py-1 font-semibold ${
                    analysisResult.analysisStatus === "Optimal"
                      ? "bg-[#ceff00] text-[#161618]"
                      : analysisResult.analysisStatus === "Moderate"
                      ? "bg-[#1d1d20] border border-white/10 text-[#ffffff]"
                      : "bg-amber-950/80 border border-amber-500/40 text-amber-200"
                  }`}
                >
                  Analysis Complete · {analysisResult.analysisStatus} Cover
                </span>
              </div>

              {/* 2. Image Dimensions & Format */}
              <div className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-2.5">
                <span className="eyebrow text-[#a0a0a8] block">
                  Image Dimensions &amp; Format
                </span>
                <div className="text-lg font-mono font-semibold text-[#ffffff] tabular-nums">
                  {info.width} × {info.height} px · {info.format}-
                  {info.bitDepth * 3} · {formatBytes(info.fileSizeBytes)}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#82828b] tabular-nums">
                  <span>{info.totalPixels.toLocaleString()} px total</span>
                  <span>
                    {info.colorSpace} ({info.channels} ch)
                  </span>
                </div>
              </div>

              {/* 3. Total Embedding Capacity */}
              <div className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="eyebrow text-[#a0a0a8]">
                    Total Embedding Capacity
                  </span>
                  <span className="eyebrow px-2 py-0.5 bg-[#161618] border border-white/10 text-[#ceff00]">
                    LSB Adaptive
                  </span>
                </div>
                <div className="text-2xl sm:text-3xl font-mono font-bold text-[#ffffff] tabular-nums">
                  {formatBytes(info.capacityBytes)}{" "}
                  <span className="text-sm font-normal text-[#a0a0a8]">
                    max payload
                  </span>
                </div>
                <div className="h-1.5 w-full bg-[#161618] border border-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[#ceff00]"
                    style={{ width: `${safeRatio}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#82828b] tabular-nums">
                  <span>3.0 bits/pixel theoretical</span>
                  <span className="text-[#ececee]">
                    Safe threshold: {formatBytes(info.safeCapacityBytes)}
                  </span>
                </div>
                <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#82828b] tabular-nums">
                  <span>
                    REC Regions:{" "}
                    <strong className="text-[#ceff00]">
                      {formatBytes(analysisResult.recommendedCapacityBytes)}
                    </strong>
                  </span>
                  <span>
                    Suitability:{" "}
                    <strong className="text-[#ffffff]">
                      {analysisResult.meanSuitabilityScore} / 100
                    </strong>
                  </span>
                </div>
              </div>

              {/* 4. Texture & Edge-Density Indicators */}
              <div className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="eyebrow text-[#a0a0a8]">
                    Texture &amp; Edge-Density Indicators
                  </span>
                  <span className="text-xs font-mono text-[#82828b] tabular-nums">
                    {analysisResult.durationMs} ms
                  </span>
                </div>

                <div className="space-y-3 text-xs font-mono tabular-nums">
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-[#ececee]">Edge Density</span>
                      <span className="text-[#ceff00]">
                        {analysisResult.edgeDensityPct}%{" "}
                        {analysisResult.edgeDensityPct >= 50
                          ? "High"
                          : analysisResult.edgeDensityPct >= 20
                          ? "Moderate"
                          : "Low"}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#161618] border border-white/10">
                      <div
                        className="h-full bg-[#ceff00]"
                        style={{
                          width: `${Math.min(100, analysisResult.edgeDensityPct)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-[#ececee]">Local Variance</span>
                      <span className="text-[#ffffff]">
                        {analysisResult.localVariance}{" "}
                        {analysisResult.localVariance >= 2000
                          ? "Optimal"
                          : "Smooth"}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#161618] border border-white/10">
                      <div
                        className="h-full bg-[#ffffff]"
                        style={{ width: `${variancePct}%` }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-[#ececee]">Noise Floor</span>
                      <span className="text-[#b8b8bf]">
                        {analysisResult.noiseFloor}{" "}
                        {analysisResult.noiseFloor < 0.25 ? "Low / Clean" : "Textured"}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#161618] border border-white/10">
                      <div
                        className="h-full bg-[#a0a0a8]"
                        style={{ width: `${noisePct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* LSB Parity & VAULT Header Probe */}
                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#82828b]">
                  <span>
                    LSB Ones: R {analysisResult.lsbParity.rOnesPct}% · G{" "}
                    {analysisResult.lsbParity.gOnesPct}% · B{" "}
                    {analysisResult.lsbParity.bOnesPct}%
                  </span>
                  <span
                    className={
                      analysisResult.vaultHeader.detected
                        ? "text-[#ceff00]"
                        : "text-[#82828b]"
                    }
                  >
                    {analysisResult.vaultHeader.detected
                      ? `VLT1 (${analysisResult.vaultHeader.mode})`
                      : "Clean Carrier"}
                  </span>
                </div>
              </div>

              {/* 5. Full-width CTA */}
              <button
                type="button"
                onClick={onProceedToRegions}
                className="w-full py-3 px-5 bg-[#ffffff] text-[#000000] hover:bg-[#e5e5e5] text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Proceed to Region Selection</span>
                <span className="material-symbols-outlined" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
