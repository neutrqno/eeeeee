import { useState } from "react";
import { fetchDiagnostics, type DiagnosticsResult } from "../api/client";
import {
  DEFAULT_BACKGROUND_SETTINGS,
  type BackgroundSettings,
} from "../components/GlyphTideCanvas";
import { formatBytes } from "../components/ImageDropzone";

interface SettingsAboutScreenProps {
  diagnostics: DiagnosticsResult | null;
  lastRoundTripMs: number | null;
  onDiagnosticsUpdated: (diag: DiagnosticsResult, roundTripMs: number) => void;
  backgroundSettings: BackgroundSettings;
  onChangeBackgroundSettings: (next: BackgroundSettings) => void;
}

export function SettingsAboutScreen({
  diagnostics,
  lastRoundTripMs,
  onDiagnosticsUpdated,
  backgroundSettings,
  onChangeBackgroundSettings,
}: SettingsAboutScreenProps) {
  const [running, setRunning] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);

  const handleColorHexChange = (
    field: "color" | "background",
    raw: string
  ) => {
    const cleaned = raw.startsWith("#") ? raw : `#${raw}`;
    onChangeBackgroundSettings({
      ...backgroundSettings,
      [field]: cleaned.toUpperCase(),
    });
  };

  const normalizeHexForPicker = (val: string, fallback: string) =>
    /^#[0-9A-Fa-f]{6}$/.test(val) ? val : fallback;

  const handleRunDiagnostics = async () => {
    setRunning(true);
    setDiagError(null);
    try {
      const { diagnostics: result, roundTripMs } = await fetchDiagnostics();
      onDiagnosticsUpdated(result, roundTripMs);
    } catch (err) {
      setDiagError(
        err instanceof Error ? err.message : "Diagnostics probe failed."
      );
    } finally {
      setRunning(false);
    }
  };

  const isHealthy = Boolean(diagnostics?.sharpReady && diagnostics?.cryptoReady);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1.5">
          <p className="eyebrow text-[#ceff00]">System Documentation / V1.0.0</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#ffffff]">
            Settings / About
          </h1>
          <p className="text-sm text-[#a0a0a8]">
            Application architecture, cryptographic specifications, and supported formats
          </p>
        </div>

        <div className="border border-white/10 bg-[#161618] px-3.5 py-2 flex items-center gap-2 text-xs font-mono shrink-0">
          <span
            className={`w-2 h-2 shrink-0 ${
              isHealthy ? "bg-[#ceff00]" : "bg-[#82828b]"
            }`}
            aria-hidden="true"
          />
          <span className="text-[#ececee]">
            {isHealthy ? "Engine Active" : "Probing Engine"}
          </span>
        </div>
      </div>

      {diagError && (
        <div
          role="alert"
          className="border border-red-500/40 border-l-2 border-l-red-500 bg-red-950/50 px-4 py-3 text-xs text-red-200"
        >
          {diagError}
        </div>
      )}

      {/* Background Customize Bar */}
      <section className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <p className="eyebrow text-[#82828b]">Customize</p>
            <h2 className="text-sm font-semibold text-[#ffffff] mt-0.5">
              Background Glyph Tide
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onChangeBackgroundSettings(DEFAULT_BACKGROUND_SETTINGS)}
            className="px-3 py-1.5 bg-[#161618] border border-white/10 text-xs font-mono text-[#ececee] hover:bg-white/5 transition-colors cursor-pointer"
          >
            Reset Defaults
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-end">
          {/* COLOR */}
          <div className="space-y-2">
            <label htmlFor="bg-glyph-color" className="eyebrow text-[#82828b] block">
              Color
            </label>
            <div className="flex items-center gap-2.5">
              <input
                id="bg-glyph-color"
                type="color"
                value={normalizeHexForPicker(
                  backgroundSettings.color,
                  DEFAULT_BACKGROUND_SETTINGS.color
                )}
                onChange={(e) =>
                  handleColorHexChange("color", e.target.value)
                }
                aria-label="Glyph color picker"
                className="w-9 h-7 p-0.5 border border-white/15 bg-[#161618] cursor-pointer shrink-0"
              />
              <input
                type="text"
                value={backgroundSettings.color}
                onChange={(e) =>
                  handleColorHexChange("color", e.target.value)
                }
                maxLength={7}
                spellCheck={false}
                aria-label="Glyph hex color"
                className="w-full px-2.5 py-1.5 bg-[#161618] border border-white/10 text-xs font-mono uppercase text-[#ececee]"
              />
            </div>
          </div>

          {/* BACKGROUND */}
          <div className="space-y-2">
            <label htmlFor="bg-canvas-color" className="eyebrow text-[#82828b] block">
              Background
            </label>
            <div className="flex items-center gap-2.5">
              <input
                id="bg-canvas-color"
                type="color"
                value={normalizeHexForPicker(
                  backgroundSettings.background,
                  DEFAULT_BACKGROUND_SETTINGS.background
                )}
                onChange={(e) =>
                  handleColorHexChange("background", e.target.value)
                }
                aria-label="Background color picker"
                className="w-9 h-7 p-0.5 border border-white/15 bg-[#161618] cursor-pointer shrink-0"
              />
              <input
                type="text"
                value={backgroundSettings.background}
                onChange={(e) =>
                  handleColorHexChange("background", e.target.value)
                }
                maxLength={7}
                spellCheck={false}
                aria-label="Background hex color"
                className="w-full px-2.5 py-1.5 bg-[#161618] border border-white/10 text-xs font-mono uppercase text-[#ececee]"
              />
            </div>
          </div>

          {/* SPEED */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="bg-speed-slider" className="eyebrow text-[#82828b]">
                Speed
              </label>
              <span className="text-xs font-mono font-semibold text-[#ceff00] tabular-nums">
                {backgroundSettings.speed.toFixed(1)}
              </span>
            </div>
            <div className="h-[30px] flex items-center">
              <input
                id="bg-speed-slider"
                type="range"
                min={0}
                max={3}
                step={0.1}
                value={backgroundSettings.speed}
                onChange={(e) =>
                  onChangeBackgroundSettings({
                    ...backgroundSettings,
                    speed: Number(e.target.value),
                  })
                }
                className="w-full accent-[#ceff00] cursor-pointer"
              />
            </div>
          </div>

          {/* CHARACTERS */}
          <div className="space-y-2">
            <label htmlFor="bg-characters-input" className="eyebrow text-[#82828b] block">
              Characters
            </label>
            <input
              id="bg-characters-input"
              type="text"
              value={backgroundSettings.characters}
              onChange={(e) =>
                onChangeBackgroundSettings({
                  ...backgroundSettings,
                  characters: e.target.value,
                })
              }
              spellCheck={false}
              className="w-full px-3 py-1.5 bg-[#161618] border border-white/10 text-xs font-mono text-[#ececee]"
            />
          </div>
        </div>
      </section>

      {/* 2x2 Architecture & Specification Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Application Information */}
        <section className="border border-white/10 bg-[#0f1013]/82 p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-[#ffffff]">
                  Application Information
                </h2>
                <p className="text-xs text-[#82828b] mt-0.5">
                  Core runtime and build telemetry
                </p>
              </div>
              <span className="eyebrow px-2 py-0.5 bg-[#161618] border border-white/10 text-[#ceff00]">
                Production
              </span>
            </div>

            <dl className="divide-y divide-white/10 text-xs">
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#82828b]">Platform</dt>
                <dd className="text-[#ffffff] font-medium text-right">
                  VAULT — Intelligent Image Steganography
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#82828b]">Version</dt>
                <dd className="font-mono text-[#ececee] text-right">
                  v1.0.0
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#82828b]">Execution Environment</dt>
                <dd className="font-mono text-[#ececee] text-right">
                  {diagnostics?.runtime ?? "Node.js"} + Sharp + Crypto
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#82828b]">Max Upload / Resolution</dt>
                <dd className="font-mono text-[#ececee] text-right tabular-nums">
                  {diagnostics ? formatBytes(diagnostics.maxUploadBytes) : "64 MB"} ·{" "}
                  {diagnostics ? diagnostics.maxPixels.toLocaleString() : "16,777,216"} px
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#82828b]">Engine Status</dt>
                <dd className="font-mono text-right flex items-center gap-2">
                  <span
                    className={`w-2 h-2 ${
                      isHealthy ? "bg-[#ceff00]" : "bg-[#82828b]"
                    }`}
                    aria-hidden="true"
                  />
                  <span className={isHealthy ? "text-[#ceff00]" : "text-[#a0a0a8]"}>
                    {isHealthy ? "Operational" : "Pending Probe"}
                  </span>
                </dd>
              </div>
            </dl>
          </div>

          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-mono text-[#82828b] tabular-nums">
              {diagnostics
                ? `Last check: Nominal (${diagnostics.selfTestMs} ms self-test · ${
                    lastRoundTripMs ?? "—"
                  } ms RTT)`
                : "Last check: Pending"}
            </span>
            <button
              id="run-diag-btn"
              type="button"
              disabled={running}
              onClick={handleRunDiagnostics}
              className="px-3.5 py-1.5 bg-[#ffffff] text-[#000000] hover:bg-[#e5e5e5] disabled:opacity-40 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                health_and_safety
              </span>
              <span>{running ? "Running..." : "Run Diagnostics"}</span>
            </button>
          </div>
        </section>

        {/* 2. Security Information */}
        <section className="border border-white/10 bg-[#0f1013]/82 p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-[#ffffff]">
                  Security Information
                </h2>
                <p className="text-xs text-[#82828b] mt-0.5">
                  Cryptographic primitives &amp; privacy guarantees
                </p>
              </div>
              <span className="eyebrow px-2 py-0.5 bg-[#161618] border border-white/10 text-[#ceff00]">
                Authenticated
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="border border-white/10 bg-[#161618] p-3.5 space-y-1">
                <span className="eyebrow text-[#82828b] block">
                  Authenticated Encryption
                </span>
                <p className="text-xs font-mono font-semibold text-[#ffffff]">
                  AES-256-GCM
                </p>
                <p className="text-xs text-[#a0a0a8] leading-relaxed">
                  256-bit key, 96-bit CSPRNG IV, and 128-bit GCM integrity tag.
                </p>
              </div>

              <div className="border border-white/10 bg-[#161618] p-3.5 space-y-1">
                <span className="eyebrow text-[#82828b] block">
                  Key Derivation
                </span>
                <p className="text-xs font-mono font-semibold text-[#ceff00]">
                  {diagnostics?.kdf ?? "scrypt (N=16384, r=8, p=1)"}
                </p>
                <p className="text-xs text-[#a0a0a8] leading-relaxed">
                  Memory-hard KDF with unique per-payload 128-bit random salt.
                </p>
              </div>

              <div className="border border-white/10 bg-[#161618] p-3.5 space-y-1">
                <span className="eyebrow text-[#82828b] block">
                  Processing Model
                </span>
                <p className="text-xs font-mono font-semibold text-[#ffffff]">
                  In-Memory Express Pipeline
                </p>
                <p className="text-xs text-[#a0a0a8] leading-relaxed">
                  Uploaded carriers and passphrases stay in volatile memory only.
                </p>
              </div>

              <div className="border border-white/10 bg-[#161618] p-3.5 space-y-1">
                <span className="eyebrow text-[#82828b] block">
                  Data Retention
                </span>
                <p className="text-xs font-mono font-semibold text-[#ffffff]">
                  No Disk Persistence
                </p>
                <p className="text-xs text-[#a0a0a8] leading-relaxed">
                  Images and secrets are discarded immediately after each request.
                </p>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#b8b8bf]">
              <span
                className="material-symbols-outlined text-[#ceff00]"
                aria-hidden="true"
              >
                verified_user
              </span>
              <span>Tamper-evident payload verification enforced</span>
            </div>
            <span className="eyebrow px-2 py-0.5 bg-[#ceff00] text-[#161618] font-semibold">
              Verified
            </span>
          </div>
        </section>

        {/* 3. Supported Image Formats */}
        <section className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#ffffff]">
                Supported Image Formats
              </h2>
              <p className="text-xs text-[#82828b] mt-0.5">
                Lossless containers required for bit-exact recovery
              </p>
            </div>
            <span className="eyebrow px-2 py-0.5 bg-[#161618] border border-white/10 text-[#ceff00]">
              Lossless Only
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="border border-white/10 border-l-2 border-l-[#ceff00] bg-[#161618] p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-[#ffffff]">
                  PNG
                </span>
                <span className="eyebrow text-[#ceff00]">Recommended</span>
              </div>
              <p className="text-xs text-[#a0a0a8]">
                PNG-24 &amp; PNG-32 lossless RGB/RGBA channels.
              </p>
            </div>

            <div className="border border-white/10 bg-[#161618] p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-[#ffffff]">
                  BMP
                </span>
                <span className="eyebrow text-[#82828b]">Supported</span>
              </div>
              <p className="text-xs text-[#a0a0a8]">
                Uncompressed 24-bit &amp; 32-bit bitmap pixel arrays.
              </p>
            </div>

            <div className="border border-white/10 bg-[#161618] p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-[#ffffff]">
                  TIFF
                </span>
                <span className="eyebrow text-[#82828b]">Supported</span>
              </div>
              <p className="text-xs text-[#a0a0a8]">
                Uncompressed or LZW lossless raster frames.
              </p>
            </div>
          </div>

          <div className="border border-red-500/40 border-l-2 border-l-red-500 bg-red-950/45 p-3.5 space-y-1">
            <p className="text-xs font-semibold text-red-200">
              Why Lossy JPEG is Excluded
            </p>
            <p className="text-xs text-red-200/85 leading-relaxed">
              JPEG compression applies Discrete Cosine Transform (DCT) quantization
              and chroma subsampling, which permanently alters least-significant
              bits (LSBs) and corrupts encrypted payloads.
            </p>
          </div>
        </section>

        {/* 4. Project Details */}
        <section className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#ffffff]">
                Project Details
              </h2>
              <p className="text-xs text-[#82828b] mt-0.5">
                3-Stage Deterministic Steganography Architecture
              </p>
            </div>
            <span className="eyebrow px-2 py-0.5 bg-[#161618] border border-white/10 text-[#ececee]">
              Architecture
            </span>
          </div>

          <div className="border border-white/10 bg-[#161618] p-3 space-y-2">
            <span className="eyebrow text-[#82828b] block">
              Processing Pipeline — 3-Stage Deterministic Flow
            </span>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <span className="px-2.5 py-1 bg-[#0f1013] border border-white/10 text-[#ececee]">
                1. Spatial Texture Analyzer
              </span>
              <span className="text-[#ceff00]" aria-hidden="true">
                →
              </span>
              <span className="px-2.5 py-1 bg-[#0f1013] border border-white/10 text-[#ececee]">
                2. Adaptive LSB Embedder
              </span>
              <span className="text-[#ceff00]" aria-hidden="true">
                →
              </span>
              <span className="px-2.5 py-1 bg-[#0f1013] border border-white/10 text-[#ceff00]">
                3. Cryptographic Module
              </span>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-start gap-3 border border-white/10 bg-[#161618] p-3">
              <span className="font-mono font-semibold text-[#ceff00] shrink-0">
                01
              </span>
              <div>
                <p className="font-semibold text-[#ffffff]">
                  Spatial Texture Analyzer
                </p>
                <p className="text-[#a0a0a8] mt-0.5">
                  Computes upper-7-bit luminance gradients and local variance across
                  an 8×6 matrix to isolate high-complexity regions.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 border border-white/10 bg-[#161618] p-3">
              <span className="font-mono font-semibold text-[#ceff00] shrink-0">
                02
              </span>
              <div>
                <p className="font-semibold text-[#ffffff]">
                  Adaptive LSB Embedder
                </p>
                <p className="text-[#a0a0a8] mt-0.5">
                  Allocates payload bits into selected high-entropy regions to
                  minimize visual and statistical distortion.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 border border-white/10 bg-[#161618] p-3">
              <span className="font-mono font-semibold text-[#ceff00] shrink-0">
                03
              </span>
              <div>
                <p className="font-semibold text-[#ffffff]">
                  Cryptographic Module
                </p>
                <p className="text-[#a0a0a8] mt-0.5">
                  Enforces AES-256-GCM authenticated encryption with scrypt key
                  derivation prior to bit-level embedding.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
